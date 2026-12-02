import { describe, expect, it } from 'vitest';
import { socialPlatform } from './social';

describe('socialPlatform', () => {
  it('names the platform from the domain, subdomains included', () => {
    expect(socialPlatform('https://x.com/kairakuen')).toBe('X');
    expect(socialPlatform('https://twitter.com/kairakuen')).toBe('X');
    expect(socialPlatform('https://www.instagram.com/hitachikaihin/')).toBe('Instagram');
    expect(socialPlatform('https://m.facebook.com/example')).toBe('Facebook');
    expect(socialPlatform('https://page.line.me/abc')).toBe('LINE');
    expect(socialPlatform('https://lin.ee/abc')).toBe('LINE');
  });

  it('rejects other sites, look-alike domains and non-URLs', () => {
    expect(socialPlatform('https://www.city.mito.lg.jp/')).toBeUndefined();
    expect(socialPlatform('https://notx.com/a')).toBeUndefined();
    expect(socialPlatform('not a url')).toBeUndefined();
  });
});
