import { mkdtemp, mkdir, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { migrateLibrary } = createRequire(import.meta.url)('../../electron/library-migration.cjs');
let workspace: string;
let source: string;
let target: string;

beforeEach(async () => {
  workspace = await realpath(await mkdtemp(join(tmpdir(), 'lingualoop-migration-test-')));
  source = join(workspace, 'old');
  target = join(workspace, 'new');
  await mkdir(join(source, 'course'), { recursive: true });
  await mkdir(target);
  await writeFile(join(source, 'course', 'video.mp4'), Buffer.from([2, 7, 91]));
  await writeFile(join(source, 'course', 'progress.json'), '{"currentIndex":5}');
});

afterEach(async () => {
  await rm(workspace, { force: true, recursive: true });
});

describe('moving a course library', () => {
  it('verifies and commits all data before moving the originals to the recycle bin', async () => {
    const commit = vi.fn(async (folder: string) => {
      expect(await readFile(join(folder, 'course', 'video.mp4'))).toEqual(Buffer.from([2, 7, 91]));
      expect(await readFile(join(folder, 'course', 'progress.json'), 'utf8')).toBe('{"currentIndex":5}');
      expect(await readdir(source)).toEqual(['course']);
    });
    const trash = vi.fn(async (folder: string) => rm(folder, { recursive: true }));
    await expect(migrateLibrary(source, target, commit, trash)).resolves.toEqual({ folder: target, retainedOriginals: false });
    expect(commit).toHaveBeenCalledOnce();
    expect(trash).toHaveBeenCalledWith(join(source, 'course'));
    expect(await readdir(source)).toEqual([]);
    expect(await readdir(target)).toEqual(['course']);
  });

  it('rolls back the copy if saving the new location fails', async () => {
    const trash = vi.fn();
    await expect(migrateLibrary(source, target, () => { throw new Error('write failed'); }, trash)).rejects.toThrow('write failed');
    expect(await readdir(target)).toEqual([]);
    expect(await readFile(join(source, 'course', 'progress.json'), 'utf8')).toBe('{"currentIndex":5}');
    expect(trash).not.toHaveBeenCalled();
  });

  it('rejects occupied or overlapping folders without modifying them', async () => {
    const commit = vi.fn();
    const trash = vi.fn();
    await writeFile(join(target, 'existing.txt'), 'keep');
    await expect(migrateLibrary(source, target, commit, trash)).rejects.toThrow('空文件夹');
    await expect(migrateLibrary(source, join(source, 'course'), commit, trash)).rejects.toThrow('互不包含');
    expect(await readFile(join(target, 'existing.txt'), 'utf8')).toBe('keep');
    expect(commit).not.toHaveBeenCalled();
    expect(trash).not.toHaveBeenCalled();
  });

  it('keeps a usable new library if the original volume cannot recycle a file', async () => {
    const commit = vi.fn();
    await expect(migrateLibrary(source, target, commit, () => { throw new Error('recycle unavailable'); }))
      .resolves.toEqual({ folder: target, retainedOriginals: true });
    expect(await readdir(source)).toEqual(['course']);
    expect(await readdir(target)).toEqual(['course']);
  });
});
