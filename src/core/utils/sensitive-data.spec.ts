import { maskSensitive, maskSensitiveDeep, withMaskedDescription } from './sensitive-data';

describe('maskSensitive', () => {
  it.each([
    // CPF
    ['PIX ENVIADO JOAO SILVA CPF 123.456.789-09', 'PIX ENVIADO JOAO SILVA CPF ***.456.789-**'],
    ['PIX RECEBIDO 12345678909 MARIA', 'PIX RECEBIDO ***456789** MARIA'],
    // CNPJ
    ['PAGTO 12.345.678/0001-90 LOJA', 'PAGTO **.345.678/****-** LOJA'],
    ['PIX 12345678000190 LOJA', 'PIX **345678****** LOJA'],
    // e-mail (chave Pix)
    ['PIX ENVIADO joao.silva@gmail.com', 'PIX ENVIADO j***@gmail.com'],
    // chave aleatória (UUID)
    [
      'PIX chave 3f2b8c1e-9d4a-4e6b-8f7c-1a2b3c4d5e6f',
      'PIX chave ********-****-****-****-********5e6f',
    ],
    // telefone
    ['PIX +5511987654321', 'PIX +55*******4321'],
    ['PIX ENVIADO (11) 98765-4321 JOAO', 'PIX ENVIADO (**) *****-4321 JOAO'],
    ['TEL 11 98765-4321', 'TEL ** *****-4321'],
    ['TEL +55 11 98765-4321', 'TEL +55 ** *****-4321'],
    // cartão
    ['COMPRA CARTAO 4111 1111 1111 1234', 'COMPRA CARTAO **** **** **** 1234'],
    ['COMPRA 4111111111111234', 'COMPRA ************1234'],
    // agência e conta rotuladas
    ['TED AG 1234 CONTA 123456-7 JOAO', 'TED AG **34 CONTA *****6-7 JOAO'],
    ['TED agência: 0001 c/c 98765-4', 'TED agência: **01 c/c ****5-4'],
  ])('%s', (input, expected) => {
    expect(maskSensitive(input)).toBe(expected);
  });

  it('não altera descrições comuns', () => {
    for (const text of [
      'IFOOD *RESTAURANTE',
      'Compra parcelada 3/12',
      'Saldo inicial',
      'UBER TRIP 2024-12-17',
      'Conta de luz dezembro',
      'NF 12345',
      'Ajuste de conciliação (diferença com o extrato bancário)',
    ]) {
      expect(maskSensitive(text)).toBe(text);
    }
  });

  it('é idempotente: mascarar de novo não muda nada', () => {
    const inputs = [
      'PIX ENVIADO JOAO SILVA CPF 123.456.789-09',
      'PIX RECEBIDO 12345678909',
      'PAGTO 12.345.678/0001-90',
      'PIX joao.silva@gmail.com',
      'PIX 3f2b8c1e-9d4a-4e6b-8f7c-1a2b3c4d5e6f',
      'PIX +5511987654321 (11) 98765-4321',
      'CARTAO 4111 1111 1111 1234',
      'TED AG 1234 CONTA 123456-7',
    ];
    for (const input of inputs) {
      const once = maskSensitive(input);
      expect(maskSensitive(once)).toBe(once);
    }
  });

  it('aceita null e undefined', () => {
    expect(maskSensitive(null)).toBeNull();
    expect(maskSensitive(undefined)).toBeUndefined();
  });
});

describe('maskSensitiveDeep', () => {
  it('mascara strings dentro de objetos e listas, mantendo o resto', () => {
    expect(
      maskSensitiveDeep({
        description: 'PIX 123.456.789-09',
        amount: 1500,
        tags: ['joao@gmail.com', 'ok'],
        nested: { note: 'TEL (11) 98765-4321' },
        when: null,
      }),
    ).toEqual({
      description: 'PIX ***.456.789-**',
      amount: 1500,
      tags: ['j***@gmail.com', 'ok'],
      nested: { note: 'TEL (**) *****-4321' },
      when: null,
    });
  });
});

describe('withMaskedDescription', () => {
  it('mascara a descrição antes de gravar', () => {
    expect(withMaskedDescription({ amount: 10, description: 'PIX 123.456.789-09' })).toEqual({
      amount: 10,
      description: 'PIX ***.456.789-**',
    });
  });

  it('não cria o campo quando a atualização não mexe na descrição', () => {
    const data = { category: 'food' } as { category: string; description?: string };
    expect(withMaskedDescription(data)).toEqual({ category: 'food' });
    expect(withMaskedDescription(data)).not.toHaveProperty('description');
  });

  it('mantém null', () => {
    expect(withMaskedDescription({ description: null })).toEqual({ description: null });
  });
});
