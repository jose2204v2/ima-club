// utils/pricing.ts

export type Rate = {
  id: string;
  barco_id: string | null;
  temporada_id: string | null;
  duracion_horas: number;
  price: number;
  discount_pct: number | null;
  temporadas?: { name: string; start_date: string | null; end_date: string | null } | null;
};

// 1. Traducir texto a horas (duración)
export const getDurationFromTimeSlot = (timeSlot: string): number => {
  if (timeSlot.includes("Full Day") || timeSlot.includes("7h")) return 7;
  return 3.5; // Por defecto 3.5h para Morning, Afternoon, Sunset
};

// 2. Calcular el precio final con descuento
export const calculateFinalPrice = (basePrice: number, discountPct: number) => {
  return basePrice - (basePrice * (discountPct / 100));
};

// 3. Encontrar la tarifa exacta (Lógica robusta por strings)
export const findApplicableRate = (
  rates: Rate[], 
  boatId: string, 
  dateStr: string, 
  timeSlot: string
) => {
  if (!dateStr || !timeSlot || !boatId) return null;

  // Forzar formato YYYY-MM-DD cortando cualquier hora que venga de más
  const targetDate = dateStr.split('T')[0]; 
  const duration = getDurationFromTimeSlot(timeSlot);

  return rates.find(r => {
    // Comprobar barco y duración (forzando a número)
    if (r.barco_id !== boatId || Number(r.duracion_horas) !== duration) return false;
    
    if (!r.temporadas?.start_date || !r.temporadas?.end_date) return false;

    // Cortar las fechas de temporada a YYYY-MM-DD también
    const start = r.temporadas.start_date.split('T')[0];
    const end = r.temporadas.end_date.split('T')[0];

    // Al ser strings tipo "2026-11-09", la comparación alfabética funciona perfecto para fechas
    return targetDate >= start && targetDate <= end;
  });
};