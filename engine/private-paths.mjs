import fs from 'node:fs';
import path from 'node:path';
import { check } from './memory-store.mjs';

export function noAliases(target) {
  for (let p = path.resolve(target); ; p = path.dirname(p)) {
    try { check(!fs.lstatSync(p).isSymbolicLink(), 'PRIVATE_PATH_ALIAS_FORBIDDEN'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (path.dirname(p) === p) break;
  }
}
export function privateDirectory(directory) {
  noAliases(directory); fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  noAliases(directory); check(fs.lstatSync(directory).isDirectory(), 'PRIVATE_DIRECTORY_REQUIRED');
  fs.chmodSync(directory, 0o700); return directory;
}
export function ordinaryFile(filename) {
  noAliases(filename);
  if (fs.existsSync(filename)) {
    const info = fs.lstatSync(filename);
    check(info.isFile() && info.nlink === 1, 'PRIVATE_FILE_REQUIRED');
  }
}
