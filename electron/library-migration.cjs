const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const files = fs.promises;

function canonicalKey(folder) {
  return process.platform === 'win32' ? folder.toLowerCase() : folder;
}

async function fileHash(file) {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

async function copyVerified(source, destination) {
  const entry = await files.lstat(source);
  if (entry.isDirectory()) {
    await files.mkdir(destination);
    for (const name of await files.readdir(source)) {
      await copyVerified(path.join(source, name), path.join(destination, name));
    }
    return;
  }
  if (!entry.isFile()) throw new Error('当前课程目录包含快捷链接或特殊文件，无法安全搬运。');
  await files.copyFile(source, destination, fs.constants.COPYFILE_EXCL);
  if (await fileHash(source) !== await fileHash(destination)) {
    throw new Error(`文件校验失败：${path.basename(source)}`);
  }
}

async function migrateLibrary(previous, selected, commit, trash) {
  const source = await files.realpath(previous);
  const destination = await files.realpath(selected);
  const sourceKey = canonicalKey(source);
  const destinationKey = canonicalKey(destination);
  if (sourceKey === destinationKey) return null;
  if (sourceKey.startsWith(`${destinationKey}${path.sep}`) || destinationKey.startsWith(`${sourceKey}${path.sep}`)) {
    throw new Error('请选择与当前课程目录互不包含的空文件夹。');
  }
  if ((await files.readdir(destination)).length) throw new Error('请选择空文件夹，或在选择窗口中创建一个新文件夹。');

  const entries = await files.readdir(source);
  // Stage on the destination volume so the same flow also works across drives.
  const staging = await files.mkdtemp(path.join(destination, '.lingualoop-move-'));
  const moved = [];
  try {
    for (const name of entries) await copyVerified(path.join(source, name), path.join(staging, name));
    if ((await files.readdir(destination)).some((name) => name !== path.basename(staging))) {
      throw new Error('目标文件夹在搬运期间加入了其他文件，请换一个空文件夹。');
    }
    for (const name of entries) {
      await files.rename(path.join(staging, name), path.join(destination, name));
      moved.push(name);
    }
    await commit(destination);
  } catch (error) {
    for (const name of moved) {
      await files.rename(path.join(destination, name), path.join(staging, name)).catch(() => {});
    }
    throw error;
  } finally {
    // The only recursive cleanup target is the directory created by mkdtemp above.
    await files.rm(staging, { recursive: true, force: true }).catch(() => {});
  }
  let retainedOriginals = false;
  for (const name of entries) {
    try { await trash(path.join(source, name)); }
    catch { retainedOriginals = true; }
  }
  return { folder: destination, retainedOriginals };
}

module.exports = { migrateLibrary };
