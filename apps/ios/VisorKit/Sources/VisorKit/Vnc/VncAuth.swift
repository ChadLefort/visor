import CommonCrypto
import Foundation

public enum VncAuthError: Error, LocalizedError, Equatable, Sendable {
  case invalidChallengeLength(Int)
  case encryptionFailed(Int32)

  public var errorDescription: String? {
    switch self {
    case .invalidChallengeLength(let count):
      "Expected a 16-byte VNC challenge, received \(count) bytes."
    case .encryptionFailed(let status):
      "VNC authentication encryption failed (status \(status))."
    }
  }
}

public enum VncAuth {
  public static let challengeLength = 16
  public static let keyLength = 8

  public static func reverseBits(_ byte: UInt8) -> UInt8 {
    var value = byte
    value = ((value & 0xF0) >> 4) | ((value & 0x0F) << 4)
    value = ((value & 0xCC) >> 2) | ((value & 0x33) << 2)
    value = ((value & 0xAA) >> 1) | ((value & 0x55) << 1)
    return value
  }

  public static func desKey(from password: String) -> [UInt8] {
    let raw = Array(password.utf8.prefix(keyLength))
    var key = [UInt8](repeating: 0, count: keyLength)

    for index in raw.indices {
      key[index] = reverseBits(raw[index])
    }

    return key
  }

  public static func response(challenge: Data, password: String) throws -> Data {
    guard challenge.count == challengeLength else {
      throw VncAuthError.invalidChallengeLength(challenge.count)
    }

    let key = desKey(from: password)
    var output = [UInt8](repeating: 0, count: challengeLength)
    var bytesWritten = 0

    let status: CCCryptorStatus = challenge.withUnsafeBytes { inputPtr in
      key.withUnsafeBytes { keyPtr in
        output.withUnsafeMutableBytes { outPtr in
          CCCrypt(
            CCOperation(kCCEncrypt),
            CCAlgorithm(kCCAlgorithmDES),
            CCOptions(kCCOptionECBMode),
            keyPtr.baseAddress,
            keyLength,
            nil,
            inputPtr.baseAddress,
            challengeLength,
            outPtr.baseAddress,
            challengeLength,
            &bytesWritten
          )
        }
      }
    }

    guard status == kCCSuccess, bytesWritten == challengeLength else {
      throw VncAuthError.encryptionFailed(status)
    }

    return Data(output)
  }
}
