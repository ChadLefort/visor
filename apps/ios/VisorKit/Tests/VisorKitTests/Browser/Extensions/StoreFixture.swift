import CryptoKit
import Foundation
import Security

@testable import VisorKit

struct StoreFixture {
  let own: SecKey
  let publisher = P256.Signing.PrivateKey()

  init() throws {
    let kind = [kSecAttrKeyType: kSecAttrKeyTypeRSA, kSecAttrKeySizeInBits: 2048] as CFDictionary

    guard let own = SecKeyCreateRandomKey(kind, nil) else { throw CocoaError(.coderInvalidValue) }

    self.own = own
  }

  var id: String { StoreExtension.id(of: key) }
  var google: Data { Data(SHA256.hash(data: publisher.publicKey.derRepresentation)) }

  var key: Data {
    let bare = SecKeyCopyPublicKey(own).flatMap { SecKeyCopyExternalRepresentation($0, nil) as Data? } ?? Data()
    let rsa: [UInt8] = [
      0x30, 0x82, 0x01, 0x22, 0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00,
      0x03, 0x82, 0x01, 0x0f, 0x00,
    ]

    return Data(rsa) + bare
  }

  func file(_ archive: Data, signing signed: Data? = nil, owned: Bool = true, published: Bool = true) throws -> Data {
    let identity = Self.field(1, Data(SHA256.hash(data: key).prefix(16)))
    let message =
      Data("CRX3 SignedData\0".utf8) + Self.number(identity.count) + identity + (signed ?? archive)
    var header = Data()

    if owned {
      let signature = SecKeyCreateSignature(own, .rsaSignatureMessagePKCS1v15SHA256, message as CFData, nil) as Data?

      header += Self.field(2, Self.field(1, key) + Self.field(2, signature ?? Data()))
    }

    if published {
      let signature = try publisher.signature(for: message).derRepresentation

      header += Self.field(3, Self.field(1, publisher.publicKey.derRepresentation) + Self.field(2, signature))
    }

    header += Self.field(10000, identity)

    return Data("Cr24".utf8) + Self.number(3) + Self.number(header.count) + header + archive
  }

  private static func number(_ value: Int) -> Data { withUnsafeBytes(of: UInt32(value).littleEndian) { Data($0) } }

  private static func field(_ number: Int, _ value: Data) -> Data {
    varint(number << 3 | 2) + varint(value.count) + value
  }

  private static func varint(_ value: Int) -> Data {
    value < 128 ? Data([UInt8(value)]) : Data([UInt8(value & 127 | 128)]) + varint(value >> 7)
  }
}
