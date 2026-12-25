const VERSION_LINE = /^(\s*\/\/\s*@version\s+)(\S+)(.*)$/m;

/**
 * 递增语义化版本号（patch+1），非 semver 时退回 0.1.1。
 * 只保留主/次/修订三段，丢弃 -beta、+build 之类的后缀，避免 manifest 兼容问题。
 */
export const bumpSemver = (version?: string): string => {
  const matched = (version || '').trim().match(/^(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!matched) return '0.1.1';
  const major = Number(matched[1]);
  const minor = Number(matched[2]);
  const patch = Number(matched[3] || 0) + 1;
  return `${major}.${minor}.${patch}`;
};

/**
 * 保存前递增代码头部里的 @version。
 * 没有 @version 行时原样返回，version 为空字符串，由调用方决定是否回退。
 */
export const bumpVersionInCode = (code: string): { code: string; version: string } => {
  const matched = code.match(VERSION_LINE);
  if (!matched) return { code, version: '' };
  const nextVersion = bumpSemver(matched[2]);
  return {
    code: code.replace(VERSION_LINE, `$1${nextVersion}$3`),
    version: nextVersion
  };
};
