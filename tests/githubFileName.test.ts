import { describe, it, expect } from 'vitest';
import { toScriptFileName } from '../services/githubRepo';

describe('toScriptFileName', () => {
  it('保留中文、字母、数字、下划线与连字符', () => {
    expect(toScriptFileName('my_script-01')).toBe('my_script-01.user.js');
    expect(toScriptFileName('脚本-中文')).toBe('脚本-中文.user.js');
  });

  it('把空格与路径分隔符等非法字符替换为下划线', () => {
    expect(toScriptFileName('a b/c:d')).toBe('a_b_c_d.user.js');
  });

  it('上传、删除与存在性检查共用同一规则', () => {
    const name = 'same name';
    expect(toScriptFileName(name)).toBe('same_name.user.js');
  });
});
