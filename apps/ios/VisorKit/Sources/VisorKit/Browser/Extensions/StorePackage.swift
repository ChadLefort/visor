import CryptoKit
import Foundation
import Security

// oxlint-disable-next-line visor/comments -- the layout of a CRX3 file, from Chromium's crx3.proto
/// An extension as the Chrome Web Store sends it: a zip behind a header with the signatures over it. Like Chrome, this
/// takes only a file that every signature in it fits, with the extension's own key and Google's among them.
public struct StorePackage: Sendable {
  public enum Damage: Error, Equatable {
    case format, signature, otherExtension
  }

  private enum Field {
    static let rsa = 2
    static let ecdsa = 3
    static let signed = 10000
    static let key = 1
    static let signature = 2
    static let id = 1
  }

  // oxlint-disable-next-line visor/comments -- kPublisherKeyHash in Chromium's crx_verifier.cc
  static let google = Data([
    0x61, 0xf7, 0xf2, 0xa6, 0xbf, 0xcf, 0x74, 0xcd, 0x0b, 0xc1, 0xfe, 0x24, 0x97, 0xcc, 0x9b, 0x04, 0x25, 0x4c, 0x65,
    0x8f, 0x79, 0xf2, 0x14, 0x53, 0x92, 0x86, 0x7e, 0xa8, 0x36, 0x63, 0x67, 0xcf,
  ])

  public let key: Data
  public let archive: Data

  public init(_ file: Data, of id: String) throws(Damage) { try self.init(file, of: id, publisher: Self.google) }

  init(_ file: Data, of id: String, publisher: Data) throws(Damage) {
    let file = Data(file)

    guard file.starts(with: Data("Cr24".utf8)), let version = Self.number(file, at: 4), version == 3,
      let length = Self.number(file, at: 8), length < file.count - 12
    else { throw .format }

    let archive = Data(file[(12 + length)...])

    guard let header = Self.fields(Data(file[12..<(12 + length)])),
      let signed = header.first(where: { $0.number == Field.signed })?.value,
      let own = Self.fields(signed)?.first(where: { $0.number == Field.id })?.value
    else { throw .format }

    guard StoreExtension.id(Array(own)) == id else { throw .otherExtension }

    let message =
      Data("CRX3 SignedData\0".utf8) + withUnsafeBytes(of: UInt32(signed.count).littleEndian) { Data($0) } + signed
      + archive
    var keys: [Data] = []

    for (number, value) in header where number == Field.rsa || number == Field.ecdsa {
      guard let proof = Self.fields(value), let key = proof.first(where: { $0.number == Field.key })?.value,
        let signature = proof.first(where: { $0.number == Field.signature })?.value
      else { throw .format }

      guard number == Field.rsa ? Self.fitsRSA(signature, message, key) : Self.fitsECDSA(signature, message, key)
      else { throw .signature }

      keys.append(key)
    }

    guard keys.contains(where: { Data(SHA256.hash(data: $0)) == publisher }),
      let key = keys.first(where: { StoreExtension.id(of: $0) == id })
    else { throw .signature }

    self.key = key
    self.archive = archive
  }

  private static func number(_ file: Data, at start: Int) -> Int? {
    guard file.count >= start + 4 else { return nil }

    return file[start..<(start + 4)].reversed().reduce(0) { $0 << 8 | Int($1) }
  }

  private static func fitsRSA(_ signature: Data, _ message: Data, _ key: Data) -> Bool {
    let kind = [kSecAttrKeyType: kSecAttrKeyTypeRSA, kSecAttrKeyClass: kSecAttrKeyClassPublic] as CFDictionary

    guard let key = SecKeyCreateWithData(key as CFData, kind, nil) else { return false }

    return SecKeyVerifySignature(
      key, .rsaSignatureMessagePKCS1v15SHA256, message as CFData, signature as CFData, nil)
  }

  private static func fitsECDSA(_ signature: Data, _ message: Data, _ key: Data) -> Bool {
    guard let key = try? P256.Signing.PublicKey(derRepresentation: key),
      let signature = try? P256.Signing.ECDSASignature(derRepresentation: signature)
    else { return false }

    return key.isValidSignature(signature, for: message)
  }

  private static func fields(_ data: Data) -> [(number: Int, value: Data)]? {
    var rest = data[...]
    var found: [(number: Int, value: Data)] = []

    func varint() -> Int? {
      var value = 0

      for shift in stride(from: 0, to: 35, by: 7) {
        guard let byte = rest.popFirst() else { return nil }

        value |= Int(byte & 127) << shift

        if byte < 128 { return value }
      }

      return nil
    }

    while !rest.isEmpty {
      guard let tag = varint(), tag & 7 == 2, let length = varint(), length <= rest.count else { return nil }

      found.append((tag >> 3, Data(rest.prefix(length))))
      rest = rest.dropFirst(length)
    }

    return found
  }
}
