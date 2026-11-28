import Foundation
import VisorKit

/// A Visor and the certificate it would have this phone trust, for the owner to confirm first.
struct TrustOffer: Identifiable {
  enum Source {
    case link(PairingLink)
    case nearby(Data)
  }

  let id = UUID()
  let origin: URL
  let name: String?
  /// The certificate's fingerprint, when there is one to trust.
  let fingerprint: String?
  /// Whether it would replace the certificate this phone trusts for its own Visor's address.
  let replaces: Bool
  let source: Source

  init(_ link: PairingLink, offer: PairingOffer) {
    origin = link.origin
    name = nil
    fingerprint = link.caURL == nil ? nil : link.fingerprint
    replaces = offer == .newCertificate
    source = .link(link)
  }

  init(nearby visor: NearbyVisor, authority: Data) {
    origin = visor.url
    name = visor.name
    fingerprint = CertificateFingerprint.shown(authority)
    replaces = false
    source = .nearby(authority)
  }

  var host: String { origin.host() ?? origin.absoluteString }

  var title: String {
    replaces ? "Trust another certificate for \(host)?" : "Sign in to \(name.map { "\($0) at \(host)" } ?? host)?"
  }

  var message: String {
    let check = fingerprint.map { " Its certificate's SHA-256 fingerprint is \($0)." } ?? ""

    return replaces
      ? "This iPhone already trusts another certificate for \(host). Continue only if you reset Visor's certificate there."
        + check
      : "Continue only if this is your Visor. You'll sign in to it with its own password." + check
  }

  func authority() async throws -> Data? {
    switch source {
    case .link(let link): try await link.fetchAuthority()
    case .nearby(let authority): authority
    }
  }
}
