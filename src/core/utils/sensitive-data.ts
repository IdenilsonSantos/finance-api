/**
 * Mascaramento de dados pessoais em texto livre (descrições de transações,
 * nomes de arquivo, notificações, log de atividades).
 *
 * O dado é mascarado ANTES de ir para o banco e o original é descartado: se o
 * banco vazar, não há CPF, chave Pix, telefone, e-mail, cartão ou conta para
 * expor. Nomes de pessoas ficam visíveis de propósito (dizem para quem foi o
 * Pix, e detectar nome por regra confunde com nome de loja).
 *
 * Toda máscara é idempotente: mascarar um texto já mascarado não muda nada,
 * o que permite rodar o script de migração quantas vezes for preciso.
 */

/** Troca dígitos por `*`, mantendo separadores e os `keepLast` últimos dígitos. */
function maskDigits(value: string, keepLast: number): string {
  let kept = 0;
  const out: string[] = [];
  for (let i = value.length - 1; i >= 0; i--) {
    const ch = value[i];
    if (/\d/.test(ch)) {
      out.push(kept < keepLast ? ch : '*');
      kept++;
    } else {
      out.push(ch);
    }
  }
  return out.reverse().join('');
}

/** Mantém a parte central do documento (padrão do governo para CPF: ***.456.789-**). */
function maskKeepingMiddle(value: string, from: number, to: number): string {
  let index = 0;
  return value.replace(/\d/g, (d) => {
    const keep = index >= from && index < to;
    index++;
    return keep ? d : '*';
  });
}

interface Rule {
  name: string;
  pattern: RegExp;
  mask: (match: string, ...groups: string[]) => string;
}

// A ordem importa: padrões mais específicos antes dos genéricos de dígitos.
const RULES: Rule[] = [
  {
    name: 'email',
    pattern: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
    mask: (m) => {
      const at = m.indexOf('@');
      return `${m[0]}***${m.slice(at)}`;
    },
  },
  {
    // Chave Pix aleatória.
    name: 'uuid',
    pattern: /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
    mask: (m) => m.slice(0, -4).replace(/[0-9a-f]/gi, '*') + m.slice(-4),
  },
  {
    name: 'cnpj',
    pattern: /(?<!\d)\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}(?!\d)/g,
    mask: (m) => maskKeepingMiddle(m, 2, 8),
  },
  {
    name: 'cpf',
    pattern: /(?<!\d)\d{3}\.\d{3}\.\d{3}-\d{2}(?!\d)/g,
    mask: (m) => maskKeepingMiddle(m, 3, 9),
  },
  {
    // Agência e conta só quando rotuladas; número solto é ambíguo demais.
    name: 'bank-account',
    pattern: /\b(ag(?:[eêÊ]ncia)?|conta(?:\s+corrente)?|c\/c|cc)(\s*[:.]?\s*)(\d[\d.-]*\d|\d)/gi,
    mask: (_m, label: string, sep: string, value: string) =>
      `${label}${sep}${maskDigits(value, 2)}`,
  },
  {
    // Chave Pix de telefone: +5511987654321
    name: 'phone-e164',
    pattern: /\+55\d{10,11}(?!\d)/g,
    mask: (m) => `+55${maskDigits(m.slice(3), 4)}`,
  },
  {
    // (11) 98765-4321 · 11 98765-4321 · +55 11 98765-4321 · 98765-4321
    name: 'phone',
    pattern: /(?<![\d*])(?:\+55[\s-]?)?(?:\(\d{2}\)|\d{2})?[\s-]?9?\d{4}-\d{4}(?!\d)/g,
    mask: (m) => {
      const prefix = m.match(/^\s*\+55/)?.[0] ?? '';
      return prefix + maskDigits(m.slice(prefix.length), 4);
    },
  },
  {
    name: 'cnpj-raw',
    pattern: /(?<!\d)\d{14}(?!\d)/g,
    mask: (m) => maskKeepingMiddle(m, 2, 8),
  },
  {
    // Cartão: 13 a 19 dígitos, com ou sem espaço/hífen entre blocos.
    name: 'card',
    pattern: /(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g,
    mask: (m) => maskDigits(m, 4),
  },
  {
    // 11 dígitos soltos: CPF ou celular com DDD; os dois são mascarados.
    name: 'cpf-raw',
    pattern: /(?<!\d)\d{11}(?!\d)/g,
    mask: (m) => maskKeepingMiddle(m, 3, 9),
  },
];

export function maskSensitive<T extends string | null | undefined>(text: T): T {
  if (!text) return text;
  let out: string = text;
  for (const rule of RULES) {
    out = out.replace(rule.pattern, rule.mask as (substring: string, ...args: string[]) => string);
  }
  return out as T;
}

/** Mascara `description` (se presente) antes de gravar uma linha. */
export function withMaskedDescription<T extends { description?: string | null }>(data: T): T {
  return 'description' in data ? { ...data, description: maskSensitive(data.description) } : data;
}

/** Aplica maskSensitive em todas as strings de um valor JSON (objetos e listas). */
export function maskSensitiveDeep<T>(value: T): T {
  if (typeof value === 'string') return maskSensitive(value) as T;
  if (Array.isArray(value)) return value.map((v: unknown) => maskSensitiveDeep(v)) as T;
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, maskSensitiveDeep(v)]),
    ) as T;
  }
  return value;
}
