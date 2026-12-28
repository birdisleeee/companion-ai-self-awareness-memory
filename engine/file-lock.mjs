import fs from 'node:fs';
import crypto from 'node:crypto';

/** Short synchronous filesystem transaction. Never hold across model work. */
export function withFileLock(filename, action) {
  const busy = () => { throw new Error('STORE_LOCKED'); };
  const ordinary = file => {
    const info = fs.lstatSync(file);
    if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1) busy();
  };
  let fd;
  try { fd = fs.openSync(filename, 'wx', 0o600); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    let owner;
    try { ordinary(filename); owner = JSON.parse(fs.readFileSync(filename, 'utf8')); }
    catch { busy(); }
    if (!Number.isSafeInteger(owner.pid) || owner.pid <= 0 || typeof owner.token !== 'string') busy();
    try { process.kill(owner.pid, 0); busy(); }
    catch (probe) { if (probe.code !== 'ESRCH') busy(); }
    const recovery = `${filename}.recovery`;
    let recoveryFd;
    try { recoveryFd = fs.openSync(recovery, 'wx', 0o600); } catch { busy(); }
    try {
      ordinary(filename);
      if (JSON.parse(fs.readFileSync(filename, 'utf8')).token !== owner.token) busy();
      fs.unlinkSync(filename); fd = fs.openSync(filename, 'wx', 0o600);
    } finally { fs.closeSync(recoveryFd); fs.unlinkSync(recovery); }
  }
  try {
    fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, token: crypto.randomUUID() }));
    fs.fsyncSync(fd);
    const result = action();
    if (result && typeof result.then === 'function') throw new Error('ASYNC_LOCK_ACTION_FORBIDDEN');
    return result;
  } finally { fs.closeSync(fd); fs.unlinkSync(filename); }
}
