import { describe, expect, it } from 'vitest';
import { toPathGlob } from '../../src/context/exclusions';

describe('toPathGlob: user globs matched against absolute paths', () => {
  it('matches a bare file name in any folder', () => {
    expect(toPathGlob('.env*')).toBe('**/.env*');
  });

  it('matches a relative path below any folder, i.e. inside the workspace', () => {
    expect(toPathGlob('src/generated/**')).toBe('**/src/generated/**');
    expect(toPathGlob('config/keys.ts')).toBe('**/config/keys.ts');
    expect(toPathGlob('./config/keys.ts')).toBe('**/config/keys.ts');
  });

  it('keeps globs that already start with ** or are absolute', () => {
    expect(toPathGlob('**/secrets/**')).toBe('**/secrets/**');
    expect(toPathGlob('/home/me/notes/**')).toBe('/home/me/notes/**');
    expect(toPathGlob('C:/Users/me/keys/**')).toBe('C:/Users/me/keys/**');
  });

  it('accepts Windows separators and trims spaces', () => {
    expect(toPathGlob(' src\\generated\\** ')).toBe('**/src/generated/**');
  });
});
