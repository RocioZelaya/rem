/* eslint-disable import/first -- los jest.mock tienen que ir antes de los imports */
jest.mock('expo-file-system', () => {
  const log: string[] = [];
  class Directory {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
    }
    get exists() {
      return true;
    }
    create() {
      log.push(`mkdir ${this.uri}`);
    }
    delete() {
      log.push(`rm ${this.uri}`);
    }
  }
  class File extends Directory {
    copy(to: File) {
      log.push(`cp ${this.uri} ${to.uri}`);
    }
    write() {
      log.push(`write ${this.uri}`);
    }
    async bytes() {
      return new Uint8Array();
    }
  }
  return { Directory, File, Paths: { cache: 'cache', document: 'doc' }, __log: log };
});
jest.mock('expo-file-system/legacy', () => ({
  StorageAccessFramework: {
    requestDirectoryPermissionsAsync: async () => ({ granted: true, directoryUri: 'content://tree' }),
    createFileAsync: async (_d: string, name: string) => `content://tree/${name}`,
  },
}));
jest.mock('expo-document-picker', () => ({}));
jest.mock('@/db/kindle', () => ({ outbox: { add: jest.fn() } }));
const mockCopy = jest.fn(async () => true);
jest.mock('../../../modules/rem-sync', () => ({ copyToContentUri: (...a: unknown[]) => mockCopy(...(a as [])) }));

import { copyToFolder, withRenamedCopy } from '../kindle/files';

const log = () => (jest.requireMock('expo-file-system') as { __log: string[] }).__log;

beforeEach(() => {
  log().length = 0;
  mockCopy.mockClear();
});

describe('mandar al Kindle sin dejar copias (KIN-04)', () => {
  it('cada copia va en su carpeta y se borra aunque la subida falle', async () => {
    await withRenamedCopy('doc/1-a.epub', 'a.epub', async () => 'ok');
    await expect(withRenamedCopy('doc/2-a.epub', 'a.epub', async () => Promise.reject(new Error('sin wifi')))).rejects.toThrow('sin wifi');
    const dirs = log().filter((l) => l.startsWith('mkdir'));
    expect(new Set(dirs).size).toBe(2);
    expect(log().filter((l) => l.startsWith('rm'))).toHaveLength(2);
  });

  it('por USB copia nativo (sin base64); sin el módulo nuevo, escribe los bytes', async () => {
    const done: string[] = [];
    await copyToFolder([{ id: '1', uri: 'file:///doc/a.pdf', name: 'Vol #1.pdf' }], (id) => done.push(id));
    expect(mockCopy).toHaveBeenCalledWith('file:///doc/a.pdf', 'content://tree/Vol 1.pdf');
    expect(log().some((l) => l.startsWith('write'))).toBe(false);
    mockCopy.mockResolvedValueOnce(false);
    await copyToFolder([{ id: '2', uri: 'file:///doc/b.pdf', name: 'b.pdf' }], (id) => done.push(id));
    expect(log().some((l) => l.startsWith('write content://tree/b.pdf'))).toBe(true);
    expect(done).toEqual(['1', '2']);
  });
});
