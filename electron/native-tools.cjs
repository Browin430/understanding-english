const path = require('node:path');

const whisperModel = 'ggml-small.en-q5_1.bin';

function executable(name, platform = process.platform) {
  return platform === 'win32' ? `${name}.exe` : name;
}

function resourceBin(resourceRoot, { platform = process.platform, arch = process.arch, packaged = false } = {}) {
  const folder = path.join(resourceRoot, 'bin');
  return platform === 'darwin' && !packaged ? path.join(folder, `darwin-${arch}`) : folder;
}

module.exports = { executable, resourceBin, whisperModel };
