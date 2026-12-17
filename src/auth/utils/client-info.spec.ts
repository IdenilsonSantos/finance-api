import { parseClientInfo } from './client-info';

describe('parseClientInfo', () => {
  it('sem header é web', () => {
    expect(parseClientInfo({})).toEqual({
      platform: 'web',
      isMobile: false,
      deviceName: null,
    });
  });

  it.each(['ios', 'android', ' iOS ', 'ANDROID'])('%s é mobile', (value) => {
    const info = parseClientInfo({ 'x-client-platform': value });
    expect(info.isMobile).toBe(true);
    expect(info.platform).toBe(value.trim().toLowerCase());
  });

  it('valor desconhecido é tratado como web', () => {
    expect(parseClientInfo({ 'x-client-platform': 'desktop' }).platform).toBe(
      'web',
    );
  });

  it('nome do aparelho é limpo e truncado', () => {
    expect(
      parseClientInfo({ 'x-device-name': ' iPhone\n de Maria\u0007 ' })
        .deviceName,
    ).toBe('iPhone de Maria');
    expect(
      parseClientInfo({ 'x-device-name': 'x'.repeat(300) }).deviceName,
    ).toHaveLength(100);
    expect(parseClientInfo({ 'x-device-name': '   ' }).deviceName).toBeNull();
  });
});
