import { escapeTelegramHtml } from './escape-html';

describe('escapeTelegramHtml', () => {
  it('neutralizes tags and keeps the text readable', () => {
    expect(escapeTelegramHtml('</b><a href="https://evil.example">Открыть</a>')).toBe(
      '&lt;/b&gt;&lt;a href="https://evil.example"&gt;Открыть&lt;/a&gt;',
    );
    expect(escapeTelegramHtml('A & B')).toBe('A &amp; B');
  });
});