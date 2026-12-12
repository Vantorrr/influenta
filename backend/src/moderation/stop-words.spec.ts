import { findStopWords, stopWordLabels } from './stop-words';

describe('stop words', () => {
  it('flags vpn obfuscations and leaves ordinary text alone', () => {
    expect(stopWordLabels('Купить VPN для телефона')).toContain('VPN');
    expect(stopWordLabels('v p n сервис')).toContain('VPN');
    expect(stopWordLabels('в.п.н-сервис')).toContain('VPN');
    expect(stopWordLabels('ВПн')).toContain('VPN');
    expect(stopWordLabels('быстрый прокси')).toContain('VPN');
    expect(stopWordLabels('proxy для игр')).toContain('VPN');
    expect(stopWordLabels('обход блокировок телеграма')).toContain('VPN');
    expect(stopWordLabels('Реклама приложения для заметок')).toEqual([]);
    expect(stopWordLabels('созвон в пн в 15:00')).toEqual([]);
    expect(stopWordLabels('в п н сервис')).toContain('VPN');
  });

  it('flags mat with separators and look-alikes, not ordinary words', () => {
    expect(stopWordLabels('это х.у.й')).toContain('мат');
    expect(stopWordLabels('xуй')).toContain('мат');
    expect(stopWordLabels('п и з д е ц')).toContain('мат');
    expect(stopWordLabels('полная хуйня')).toContain('мат');
    expect(stopWordLabels('доставка в Херсон')).toEqual([]);
    expect(stopWordLabels('хулиган на районе')).toEqual([]);
    expect(stopWordLabels('барсука сняли в лесу')).toEqual([]);
    expect(stopWordLabels('колебания курса')).toEqual([]);
    expect(stopWordLabels('поставка товара')).toEqual([]);
    expect(stopWordLabels('корабля уже нет')).toEqual([]);
  });

  it('flags adult and scam patterns without унисекс false positive', () => {
    expect(stopWordLabels('порно ролики')).toContain('18+');
    expect(stopWordLabels('эскорт услуги')).toContain('18+');
    expect(stopWordLabels('onlyfans модель')).toContain('18+');
    expect(stopWordLabels('интим товары')).toContain('18+');
    expect(stopWordLabels('унисекс аромат')).toEqual([]);
    expect(stopWordLabels('казино онлайн')).toContain('скам/казино');
    expect(stopWordLabels('заработок без вложений')).toContain('скам/казино');
    expect(stopWordLabels('ставки на спорт')).toContain('скам/казино');
    expect(stopWordLabels('1xbet промокод')).toContain('скам/казино');
  });

  it('appends configurable extra words', () => {
    expect(findStopWords('реклама бренда Ромашка', ['ромашка']).map((h) => h.id)).toContain('custom');
    expect(findStopWords('обычный текст', ['аб'])).toEqual([]);
  });
});