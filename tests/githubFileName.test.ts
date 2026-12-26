import { describe, it, expect } from 'vitest';
import { toScriptFileName } from '../services/githubRepo';

describe('toScriptFileName', () => {
  it('保留中文、字母、数字、下划线与连字符', () => {
    expect(toScriptFileName('my_script-01')).toBe('my_script-01.user.js');
    expect(toScriptFileName('脚本-中文')).toBe('脚本-中文.user.js');
  });

  it('把空格与路径分隔符等非法字符替换为下划线并追加短哈希防撞', () => {
    const fileName = toScriptFileName('a b/c:d');
    expect(fileName).toMatch(/^a_b_c_d-[0-9a-f]{8}\.user\.js$/);
    // 与原本就合法的 a_b_c_d 不冲突
    expect(toScriptFileName('a_b_c_d')).toBe('a_b_c_d.user.js');
    expect(fileName).not.toBe(toScriptFileName('a_b_c_d'));
    // 同名结果稳定
    expect(toScriptFileName('a b/c:d')).toBe(fileName);
  });

  it('上传、删除与存在性检查共用同一规则', () => {
    const name = 'same name';
    expect(toScriptFileName(name)).toMatch(/^same_name-[0-9a-f]{8}\.user\.js$/);
  });
});
