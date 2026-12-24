import Foundation
import Testing

@testable import VisorKit

@Test func sharingSaysWhichCertificatesAreInUseAndWhenTheyChange() throws {
  let change = try JSONDecoder().decode(
    AuthorityChange.self,
    from: Data(
      #"{"holder":"https://visor-m1.local:3141","fingerprint":"0123456789abcdef99","previous":"fedcba987654321099"}"#
        .utf8))

  #expect(change.changed.contains("visor-m1.local, as 0123 4567 89ab cdef in place of fedc ba98 7654 3210."))
  #expect(change.check.contains("what visor-m1.local shows"))
}
