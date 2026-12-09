const SEMU_MAGIC = 0x53_45_4d_55;
const SEMU_HEADER = 16;

type AvccChunk = {
  type: 'description' | 'keyframe' | 'delta' | 'seed';
  payload: Uint8Array;
};

const AVCC_TAGS = ['description', 'keyframe', 'delta', 'seed'] as const;

export const createFramer = () => {
  let buffer = new Uint8Array(0);

  return (bytes: Uint8Array) => {
    const joined = new Uint8Array(buffer.length + bytes.length);

    joined.set(buffer);
    joined.set(bytes, buffer.length);

    const records: Uint8Array[] = [];
    let offset = 0;

    while (joined.length - offset >= 4) {
      const length = new DataView(joined.buffer, offset, 4).getUint32(0);

      if (joined.length - offset - 4 < length) break;

      records.push(joined.slice(offset + 4, offset + 4 + length));
      offset += 4 + length;
    }

    buffer = joined.slice(offset);

    return records;
  };
};

export const avccChunk = (record: Uint8Array): AvccChunk | undefined => {
  const type = AVCC_TAGS[(record[0] ?? 0) - 1];

  return type ? { type, payload: record.subarray(1) } : undefined;
};

const hex = (byte = 0) => byte.toString(16).padStart(2, '0');

export const avcCodec = (bytes: Uint8Array) =>
  `avc1.${hex(bytes[1])}${hex(bytes[2])}${hex(bytes[3])}`;

export const semuPacket = (packet: Uint8Array) => {
  if (packet.length > SEMU_HEADER) {
    const view = new DataView(packet.buffer, packet.byteOffset, SEMU_HEADER);

    if (view.getUint32(0) === SEMU_MAGIC && view.getUint8(4) === 1) {
      return { data: packet.subarray(SEMU_HEADER), key: (view.getUint8(5) & 1) === 1 };
    }
  }

  return { data: packet, key: undefined };
};

export const scanAccessUnit = (bytes: Uint8Array) => {
  let key = false;
  let sps: Uint8Array | undefined;

  for (let index = 0; index + 3 < bytes.length; index += 1) {
    if (bytes[index] !== 0 || bytes[index + 1] !== 0) continue;

    const start =
      bytes[index + 2] === 1 ? 3 : bytes[index + 2] === 0 && bytes[index + 3] === 1 ? 4 : 0;

    if (!start) continue;

    const type = (bytes[index + start] ?? 0) & 0x1f;

    if (type === 7) sps ??= bytes.subarray(index + start);

    if (type === 5) key = true;

    index += start;
  }

  return { key, sps };
};
