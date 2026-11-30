import fs from 'node:fs';
import path from 'node:path';

function physicalDirectory(directory) {
  let ancestor = path.resolve(directory);
  const missing = [];
  while (!fs.existsSync(ancestor)) {
    try { if (fs.lstatSync(ancestor).isSymbolicLink()) throw new Error('INVALID_RUNTIME_DIRECTORY'); }
    catch (error) { if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error; }
    const parent = path.dirname(ancestor);
    if (parent === ancestor) throw new Error('INVALID_RUNTIME_DIRECTORY');
    missing.unshift(path.basename(ancestor)); ancestor = parent;
  }
  if (!fs.statSync(ancestor).isDirectory()) throw new Error('INVALID_RUNTIME_DIRECTORY');
  return path.resolve(fs.realpathSync.native(ancestor), ...missing);
}
function comparable(directory) {
  const normalized = path.normalize(directory);
  return process.platform === 'win32' ? normalized.replace(/^\\\\\?\\UNC\\/i, '\\\\').replace(/^\\\\\?\\/, '').toLowerCase() : normalized;
}
export function assertSeparateDataDirectory(packageDirectory, directory) {
  const source = comparable(physicalDirectory(packageDirectory)), data = comparable(physicalDirectory(directory));
  const contains = (parent, child) => parent === child || child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);
  if (contains(source, data) || contains(data, source)) throw new Error('SOURCE_DATA_DIRECTORY_OVERLAP');
}
