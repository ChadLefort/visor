import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';

/**
 * Reads what Visor needs from an Android APK without Android's tools: its package, version code and
 * name from the binary `AndroidManifest.xml`, and the SHA-256 of its signing certificate from the
 * APK Signing Block.
 *
 * An APK is a ZIP. The end of central directory record gives the central directory, which gives the
 * manifest's entry, stored or deflated. The manifest is Android's binary XML: a string pool, the
 * attribute resource ids, then elements, the first of which is `<manifest>`. The signing block sits
 * just before the central directory (APK Signature Scheme v2, and v3 when the key rotated): its
 * first signer's signed data lists its certificates, DER encoded, and the first is the one Android
 * reports as the app's signature. A v1-only APK, with no signing block, is refused; Gradle has
 * written both v1 and v2 for every frame build.
 *
 * This reads, it doesn't verify: Android checks the signatures when it installs, and the frame
 * checks the certificate against its own before it hands the file over.
 */

export class ApkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ApkError';
  }
}

export type ApkFacts = {
  package: string;
  versionCode: number;
  versionName: string | undefined;
  /** The SHA-256 of the first signer's certificate, as 64 hex digits. */
  signer: string;
};

/** Reads `length` bytes at `offset` of the file. */
export type ApkSource = {
  size: number;
  read: (offset: number, length: number) => Promise<Uint8Array>;
};

const MANIFEST = 'AndroidManifest.xml';
const MANIFEST_MAX_BYTES = 1024 * 1024;
const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const EOCD_MIN = 22;
const EOCD_SEARCH = EOCD_MIN + 0xffff;
const SIG_BLOCK_MAGIC = 'APK Sig Block 42';
const SIGNATURE_V2 = 0x7109871a;
const SIGNATURE_V3 = 0xf05368c0;

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** A cursor over little-endian bytes that refuses to read past its end. */
class Reader {
  private readonly data: DataView;

  constructor(
    readonly bytes: Uint8Array,
    public at = 0,
  ) {
    this.data = view(bytes);
  }

  private need(length: number) {
    if (length < 0 || this.at + length > this.bytes.byteLength)
      throw new ApkError('The APK is cut short or damaged.');
  }

  u8() {
    this.need(1);

    return this.data.getUint8(this.at++);
  }

  u16() {
    this.need(2);

    const value = this.data.getUint16(this.at, true);

    this.at += 2;

    return value;
  }

  u32() {
    this.need(4);

    const value = this.data.getUint32(this.at, true);

    this.at += 4;

    return value;
  }

  u64() {
    this.need(8);

    const value = this.data.getBigUint64(this.at, true);

    this.at += 8;

    if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new ApkError('The APK is damaged.');

    return Number(value);
  }

  take(length: number) {
    this.need(length);

    const slice = this.bytes.subarray(this.at, this.at + length);

    this.at += length;

    return slice;
  }

  /** A block that starts with its own 32-bit length, as the signing block's fields do. */
  prefixed() {
    return new Reader(this.take(this.u32()));
  }

  get left() {
    return this.bytes.byteLength - this.at;
  }
}

type Zip = { centralOffset: number; centralSize: number };

const findEnd = async (source: ApkSource): Promise<Zip> => {
  const length = Math.min(source.size, EOCD_SEARCH);
  const tail = await source.read(source.size - length, length);
  const data = view(tail);

  for (let at = tail.byteLength - EOCD_MIN; at >= 0; at--) {
    if (data.getUint32(at, true) !== EOCD) continue;

    const centralSize = data.getUint32(at + 12, true);
    const centralOffset = data.getUint32(at + 16, true);

    if (centralOffset + centralSize > source.size - length + at) continue;

    return { centralOffset, centralSize };
  }

  throw new ApkError('That file isn’t an APK: it isn’t a ZIP archive.');
};

type Entry = { method: number; compressed: number; size: number; local: number };

const findEntry = (central: Uint8Array, name: string): Entry => {
  const reader = new Reader(central);
  const wanted = new TextEncoder().encode(name);

  while (reader.left >= 46) {
    const start = reader.at;

    if (reader.u32() !== CENTRAL) break;

    reader.at = start + 10;

    const method = reader.u16();

    reader.at = start + 20;

    const compressed = reader.u32();
    const size = reader.u32();
    const nameLength = reader.u16();
    const extraLength = reader.u16();
    const commentLength = reader.u16();

    reader.at = start + 42;

    const local = reader.u32();
    const entryName = reader.take(nameLength);

    reader.at += extraLength + commentLength;

    if (entryName.length === wanted.length && entryName.every((byte, i) => byte === wanted[i]))
      return { method, compressed, size, local };
  }

  throw new ApkError('That file isn’t an APK: it has no AndroidManifest.xml.');
};

const readEntry = async (source: ApkSource, entry: Entry) => {
  if (entry.size > MANIFEST_MAX_BYTES || entry.compressed > MANIFEST_MAX_BYTES)
    throw new ApkError('The APK’s manifest is too large.');

  const header = new Reader(await source.read(entry.local, 30));

  if (header.u32() !== LOCAL) throw new ApkError('The APK is damaged.');

  header.at = 26;

  const start = entry.local + 30 + header.u16() + header.u16();

  if (start + entry.compressed > source.size) throw new ApkError('The APK is cut short.');

  const data = await source.read(start, entry.compressed);

  if (entry.method === 0) return data;

  if (entry.method !== 8)
    throw new ApkError('The APK’s manifest is compressed in a way Android doesn’t use.');

  try {
    return new Uint8Array(inflateRawSync(data, { maxOutputLength: MANIFEST_MAX_BYTES }));
  } catch {
    throw new ApkError('The APK’s manifest is damaged.');
  }
};

const ANDROID_VERSION_CODE = 0x0101021b;
const ANDROID_VERSION_NAME = 0x0101021c;
const XML_STRING_POOL = 0x0001;
const XML_RESOURCE_MAP = 0x0180;
const XML_START_ELEMENT = 0x0102;
const TYPE_STRING = 0x03;
const TYPE_INT_DEC = 0x10;
const TYPE_INT_HEX = 0x11;
const UTF8_FLAG = 1 << 8;
const NO_INDEX = 0xffffffff;

/** A UTF-8 length: one byte, or two when the first's high bit is set. */
const utf8Length = (reader: Reader) => {
  const first = reader.u8();

  return first & 0x80 ? ((first & 0x7f) << 8) | reader.u8() : first;
};

const stringPool = (chunk: Uint8Array) => {
  const reader = new Reader(chunk, 8);
  const count = reader.u32();

  reader.u32(); // styles

  const flags = reader.u32();
  const stringsStart = reader.u32();
  const headerSize = view(chunk).getUint16(2, true);
  const offsets = new Reader(chunk, headerSize);
  const utf8 = (flags & UTF8_FLAG) !== 0;

  return (index: number) => {
    if (index === NO_INDEX || index >= count) return undefined;

    offsets.at = headerSize + index * 4;

    const at = new Reader(chunk, stringsStart + offsets.u32());

    if (utf8) {
      utf8Length(at);

      return new TextDecoder('utf-8').decode(at.take(utf8Length(at)));
    }

    const first = at.u16();
    const length = first & 0x8000 ? ((first & 0x7fff) << 16) | at.u16() : first;

    return new TextDecoder('utf-16le').decode(at.take(length * 2));
  };
};

type Attribute = {
  name: string | undefined;
  resource: number;
  type: number;
  data: number;
  text: string | undefined;
};

const manifestAttributes = (xml: Uint8Array) => {
  const reader = new Reader(xml);

  if (reader.u16() !== 0x0003) throw new ApkError('The APK’s manifest isn’t Android’s binary XML.');

  reader.u16();

  const end = Math.min(reader.u32(), xml.byteLength);
  let strings: ((index: number) => string | undefined) | undefined;
  let resources: number[] = [];

  while (reader.at + 8 <= end) {
    const start = reader.at;
    const type = reader.u16();
    const headerSize = reader.u16();
    const size = reader.u32();

    if (size < 8 || start + size > end) throw new ApkError('The APK’s manifest is damaged.');

    const chunk = xml.subarray(start, start + size);

    if (type === XML_STRING_POOL) strings = stringPool(chunk);
    else if (type === XML_RESOURCE_MAP) {
      const map = new Reader(chunk, headerSize);

      resources = Array.from({ length: Math.floor((size - headerSize) / 4) }, () => map.u32());
    } else if (type === XML_START_ELEMENT) {
      if (!strings) break;

      return startElement(chunk, headerSize, strings, resources);
    }

    reader.at = start + size;
  }

  throw new ApkError('The APK’s manifest has no <manifest> element.');
};

const startElement = (
  chunk: Uint8Array,
  headerSize: number,
  strings: (index: number) => string | undefined,
  resources: number[],
) => {
  const element = new Reader(chunk, headerSize);

  element.u32(); // namespace

  const name = strings(element.u32());
  const attributeStart = element.u16();
  const attributeSize = element.u16();
  const count = element.u16();

  if (name !== 'manifest') throw new ApkError('The APK’s manifest doesn’t start with <manifest>.');

  if (attributeSize < 20) throw new ApkError('The APK’s manifest is damaged.');

  return Array.from({ length: count }, (_, i): Attribute => {
    const attribute = new Reader(chunk, headerSize + attributeStart + i * attributeSize);

    attribute.u32(); // namespace

    const nameIndex = attribute.u32();
    const raw = attribute.u32();

    attribute.u16();
    attribute.u8();

    const type = attribute.u8();
    const data = attribute.u32();

    return {
      name: strings(nameIndex),
      resource: resources[nameIndex] ?? 0,
      type,
      data,
      text: strings(type === TYPE_STRING ? data : raw),
    };
  });
};

const readManifest = (xml: Uint8Array) => {
  const attributes = manifestAttributes(xml);

  const named = (name: string, resource: number) =>
    attributes.find((a) => a.resource === resource || (!a.resource && a.name === name));

  const pkg = attributes.find((a) => a.name === 'package' && !a.resource)?.text;
  const code = named('versionCode', ANDROID_VERSION_CODE);

  if (!pkg) throw new ApkError('The APK’s manifest names no package.');

  if (!code || (code.type !== TYPE_INT_DEC && code.type !== TYPE_INT_HEX) || code.data < 1)
    throw new ApkError('The APK’s manifest has no version code.');

  return {
    package: pkg,
    versionCode: code.data,
    versionName: named('versionName', ANDROID_VERSION_NAME)?.text,
  };
};

/** The certificate of the first signer in a v2 or v3 signature scheme block. */
const firstCertificate = (scheme: Reader) => {
  const signer = scheme.prefixed().prefixed();
  const signedData = signer.prefixed();

  signedData.prefixed(); // digests

  const certificates = signedData.prefixed();

  if (!certificates.left) throw new ApkError('The APK’s signer has no certificate.');

  return certificates.prefixed().bytes;
};

const readSigner = async (source: ApkSource, centralOffset: number) => {
  if (centralOffset < 32) throw new ApkError('The APK isn’t signed with APK Signature Scheme v2.');

  const footer = new Reader(await source.read(centralOffset - 24, 24));
  const blockSize = footer.u64();

  if (new TextDecoder('latin1').decode(footer.take(16)) !== SIG_BLOCK_MAGIC)
    throw new ApkError('The APK isn’t signed with APK Signature Scheme v2.');

  const start = centralOffset - blockSize - 8;

  if (blockSize < 32 || start < 0 || blockSize > MANIFEST_MAX_BYTES * 4)
    throw new ApkError('The APK’s signing block is damaged.');

  const pairs = new Reader(await source.read(start + 8, blockSize - 24));
  let v3: Reader | undefined;

  while (pairs.left >= 12) {
    const length = pairs.u64();

    if (length < 4) throw new ApkError('The APK’s signing block is damaged.');

    const value = new Reader(pairs.take(length));
    const id = value.u32();
    const rest = new Reader(value.take(value.left));

    if (id === SIGNATURE_V2) return firstCertificate(rest);

    if (id === SIGNATURE_V3) v3 = rest;
  }

  if (v3) return firstCertificate(v3);

  throw new ApkError('The APK isn’t signed with APK Signature Scheme v2.');
};

/** The package, version and signer of an APK, or an `ApkError` saying why it isn't one. */
export const readApk = async (source: ApkSource): Promise<ApkFacts> => {
  if (source.size < EOCD_MIN) throw new ApkError('That file isn’t an APK: it’s too small.');

  const { centralOffset, centralSize } = await findEnd(source);
  const central = await source.read(centralOffset, centralSize);
  const manifest = readManifest(await readEntry(source, findEntry(central, MANIFEST)));
  const certificate = await readSigner(source, centralOffset);

  return { ...manifest, signer: createHash('sha256').update(certificate).digest('hex') };
};

/** An APK on disk, read a piece at a time. */
export const apkFile = (path: string): ApkSource => {
  const file = Bun.file(path);

  return {
    size: file.size,
    read: async (offset, length) =>
      new Uint8Array(await file.slice(offset, offset + length).arrayBuffer()),
  };
};

/** An APK already in memory. */
export const apkBytes = (bytes: Uint8Array): ApkSource => ({
  size: bytes.byteLength,
  read: async (offset, length) => {
    if (offset < 0 || offset + length > bytes.byteLength)
      throw new ApkError('The APK is cut short.');

    return bytes.subarray(offset, offset + length);
  },
});
