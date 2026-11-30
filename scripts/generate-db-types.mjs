#!/usr/bin/env node
/**
 * Genera `utils/database.types.ts` a partir de `scripts/schema-snapshot.txt`.
 *
 * ¿Por qué así? El CLI oficial (`supabase gen types typescript`) necesita un
 * access token de Supabase y el endpoint OpenAPI de PostgREST exige una clave
 * secreta; ninguno de los dos está disponible en este entorno. El snapshot se
 * obtiene del catálogo de PostgreSQL vía MCP (ver cabecera del .txt) y este
 * script produce un archivo equivalente al del CLI.
 *
 * Uso: npm run db:types
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SNAPSHOT = path.join(ROOT, 'scripts', 'schema-snapshot.txt');
const OUT = path.join(ROOT, 'utils', 'database.types.ts');

const BASE_TYPES = {
  text: 'string',
  uuid: 'string',
  date: 'string',
  time: 'string',
  timestamptz: 'string',
  timestamp: 'string',
  varchar: 'string',
  int2: 'number',
  int4: 'number',
  int8: 'number',
  numeric: 'number',
  float4: 'number',
  float8: 'number',
  bool: 'boolean',
  Json: 'Json',
};

function tsType(raw) {
  if (raw.startsWith('enum:')) {
    return `Database["public"]["Enums"]["${raw.slice(5)}"]`;
  }
  if (raw.startsWith('arr:')) {
    const inner = raw.slice(4);
    return `${BASE_TYPES[inner] ?? inner}[]`;
  }
  return BASE_TYPES[raw] ?? 'Json';
}

function parseSnapshot(text) {
  const tables = [];
  const enums = [];
  const fks = [];
  const functions = [];
  let section = null;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (/^\[.+\]$/.test(line)) {
      section = line.slice(1, -1);
      continue;
    }
    if (section === 'TABLES') {
      const sep = line.indexOf('|');
      const name = line.slice(0, sep);
      const cols = line
        .slice(sep + 1)
        .split(',')
        .map((chunk) => {
          const parts = chunk.split(':');
          const flag = parts.pop();
          const col = parts.shift();
          const type = parts.join(':');
          return { col, type, flag };
        });
      tables.push({ name, cols });
    } else if (section === 'ENUMS') {
      const sep = line.indexOf('|');
      enums.push({ name: line.slice(0, sep), values: line.slice(sep + 1).split(',') });
    } else if (section === 'FKS') {
      const [table, col, refTable, constraint] = line.split('>');
      fks.push({ table, col, refTable, constraint });
    } else if (section === 'FUNCTIONS') {
      const [name, argsRaw, retRaw] = line.split('|');
      functions.push({
        name,
        args: parseArgs(argsRaw),
        ret: parseReturn(retRaw),
      });
    }
  }

  return { tables, enums, fks, functions };
}

function parseArgs(raw) {
  if (!raw) return [];
  return raw.split(',').map((chunk) => {
    const parts = chunk.split(':');
    let type = parts.pop();
    const optional = type.endsWith('?');
    if (optional) type = type.slice(0, -1);
    return { name: parts.join(':'), type, optional };
  });
}

function parseReturn(raw) {
  if (raw.startsWith('row:')) {
    const cols = raw
      .slice(4)
      .split(',')
      .map((chunk) => {
        // El tipo puede contener ':' (p. ej. `arr:text`), así que se corta por el
        // **primer** ':' y no por el último.
        const sep = chunk.indexOf(':');
        let type = chunk.slice(sep + 1);
        const optional = type.endsWith('?');
        if (optional) type = type.slice(0, -1);
        return { name: chunk.slice(0, sep), type, optional };
      });
    return { kind: 'row', cols };
  }
  return { kind: 'scalar', type: raw.replace(/^scalar:/, '') };
}

function renderRow(cols) {
  return cols
    .map(({ col, type, flag }) => `          ${col}: ${tsType(type)}${flag === '?' ? ' | null' : ''}`)
    .join('\n');
}

function renderInsert(cols) {
  return cols
    .map(({ col, type, flag }) => {
      const optional = flag === '!' ? '' : '?';
      const orNull = flag === '?' ? ' | null' : '';
      return `          ${col}${optional}: ${tsType(type)}${orNull}`;
    })
    .join('\n');
}

function renderUpdate(cols) {
  return cols
    .map(({ col, type, flag }) => `          ${col}?: ${tsType(type)}${flag === '?' ? ' | null' : ''}`)
    .join('\n');
}

function renderRelationships(tableName, fks) {
  const own = fks.filter((fk) => fk.table === tableName);
  if (own.length === 0) return '        Relationships: []';

  const items = own.map(
    (fk) => `          {
            foreignKeyName: "${fk.constraint}"
            columns: ["${fk.col}"]
            isOneToOne: false
            referencedRelation: "${fk.refTable}"
            referencedColumns: ["id"]
          }`
  );

  return `        Relationships: [\n${items.join(',\n')},\n        ]`;
}

function renderTables(tables, fks) {
  return tables
    .map(
      (table) => `      ${table.name}: {
        Row: {
${renderRow(table.cols)}
        }
        Insert: {
${renderInsert(table.cols)}
        }
        Update: {
${renderUpdate(table.cols)}
        }
${renderRelationships(table.name, fks)}
      }`
    )
    .join('\n');
}

function renderFunctions(functions) {
  if (functions.length === 0) return '      [_ in never]: never';

  return functions
    .map((fn) => {
      const args =
        fn.args.length === 0
          ? 'Record<PropertyKey, never>'
          : `{ ${fn.args
              .map(
                (a) =>
                  `${a.name}${a.optional ? '?' : ''}: ${tsType(a.type)}${a.optional ? ' | null' : ''}`
              )
              .join('; ')} }`;

      const returns =
        fn.ret.kind === 'row'
          ? `{\n${fn.ret.cols
              .map((c) => `          ${c.name}: ${tsType(c.type)}${c.optional ? ' | null' : ''}`)
              .join('\n')}\n        }[]`
          : tsType(fn.ret.type);

      return `      ${fn.name}: {\n        Args: ${args}\n        Returns: ${returns}\n      }`;
    })
    .join('\n');
}

function renderEnums(enums) {
  return enums.map((e) => `      ${e.name}: ${e.values.map((v) => `"${v}"`).join(' | ')}`).join('\n');
}

function renderConstants(enums) {
  return enums
    .map((e) => `      ${e.name}: [\n${e.values.map((v) => `        "${v}",`).join('\n')}\n      ],`)
    .join('\n');
}

const { tables, enums, fks, functions } = parseSnapshot(fs.readFileSync(SNAPSHOT, 'utf8'));

const header = `export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

/**
 * Tipos generados desde el esquema de Supabase (proyecto yxlciorjqvbsfzbhtrkm).
 * NO editar a mano: ejecutar \`npm run db:types\`.
 */
export type Database = {
  // Permite instanciar createClient con el tipo correcto sin parámetros extra
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
`;

const body = `${renderTables(tables, fks)}
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
${renderFunctions(functions)}
    }
    Enums: {
${renderEnums(enums)}
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]
`;

const tailA = `
export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never
`;

const tailB = `
export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
${renderConstants(enums)}
    },
  },
} as const
`;

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, header + body + tailA + tailB, 'utf8');

console.log(
  `utils/database.types.ts generado: ${tables.length} tablas, ${enums.length} enums, ${fks.length} relaciones, ${functions.length} funciones.`
);



