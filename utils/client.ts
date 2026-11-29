import { createBrowserClient } from '@supabase/ssr';
import type { Database } from './database.types';

// Variable en scope de módulo para almacenar la instancia única
let supabaseInstance: ReturnType<typeof createBrowserClient<Database>> | null = null;

/**
 * Genera y retorna una instancia única (Singleton) del cliente de Supabase para el navegador.
 * Previene la duplicación de conexiones HTTP y WebSockets en los renderizados de React 19.
 * 
 * @returns Instancia única del cliente cliente de Supabase.
 */
export function createClient() {
  // Retorna la instancia existente si ya fue creada
  if (supabaseInstance) {
    return supabaseInstance;
  }

  // Validación estricta en tiempo de ejecución para evitar fallos silenciosos
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    throw new Error(
      '❌ Error en createClient (Browser): Las variables de entorno de Supabase no están definidas.'
    );
  }

  // Inicialización de la instancia única
  supabaseInstance = createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );

  return supabaseInstance;
}
