import 'server-only';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/utils/database.types';

/**
 * Cliente de Supabase con **service role**: acceso total y sin RLS.
 *
 * ⚠️ SOLO SERVIDOR. `import 'server-only'` hace que el build falle si este módulo
 * se importa desde un componente `"use client"`. Además hay un guard en tiempo
 * de ejecución por si el bundler se saltase la comprobación.
 *
 * Reglas de uso (v3 §3.3):
 *  - NUNCA se abren políticas `anon` en RLS.
 *  - Todo acceso público pasa por Server Components / Server Actions que validan
 *    el identificador (UUID) de la propuesta antes de leer o escribir.
 *  - No devolver al navegador datos internos (capitán, comisiones, márgenes).
 */

let adminInstance: SupabaseClient<Database> | null = null;

export function createAdminClient(): SupabaseClient<Database> {
  if (typeof window !== 'undefined') {
    throw new Error(
      '❌ utils/supabase-admin.ts usa la service role key y solo puede ejecutarse en el servidor.'
    );
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url) {
    throw new Error('❌ Falta NEXT_PUBLIC_SUPABASE_URL en el entorno del servidor.');
  }
  if (!serviceRoleKey) {
    throw new Error(
      '❌ Falta SUPABASE_SERVICE_ROLE_KEY. Añádela solo en el entorno del servidor (Supabase → Project Settings → API).'
    );
  }

  if (!adminInstance) {
    adminInstance = createClient<Database>(url, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  }

  return adminInstance;
}
