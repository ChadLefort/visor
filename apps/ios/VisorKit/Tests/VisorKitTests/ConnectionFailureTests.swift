import Foundation
import Testing

@testable import VisorKit

private func words(_ code: URLError.Code, host: String = "visor.example.com") -> VisorError? {
  VisorError.reaching(host, failed: URLError(code))
}

@Test func saysThePhoneIsOfflineWhenItHasNoNetwork() {
  for code in [URLError.Code.notConnectedToInternet, .dataNotAllowed, .internationalRoamingOff] {
    #expect(words(code) == .offline)
    #expect(words(code)?.message == "This phone is offline.")
  }
}

@Test func saysWhichVisorItCantReach() {
  for code in [URLError.Code.timedOut, .cannotConnectToHost, .networkConnectionLost] {
    #expect(words(code)?.message == "Can't reach visor.example.com.")
    #expect(words(code)?.kind == .unreachable)
  }
}

@Test func pointsAtTheVPNForAPrivateAddress() {
  let vpn = " If you reach it over a VPN, check the VPN is connected."

  for host in [
    "visor-mac.local", "10.0.0.4", "172.20.1.9", "192.168.1.20", "100.101.102.103", "mac.tail1234.ts.net",
    "fd7a:115c:a1e0::1", "visor-mac",
  ] {
    #expect(words(.timedOut, host: host)?.message == "Can't reach \(host).\(vpn)")
  }

  for host in ["visor.example.com", "8.8.8.8", "172.32.0.1", "100.128.0.1", "127.0.0.1", "localhost"] {
    #expect(words(.timedOut, host: host)?.message == "Can't reach \(host).")
  }
}

@Test func pointsAtTheVPNForANameThatDidntResolve() {
  for code in [URLError.Code.cannotFindHost, .dnsLookupFailed] {
    #expect(
      words(code)?.message
        == "Can't reach visor.example.com. If you reach it over a VPN, check the VPN is connected.")
  }
}

@Test func saysToPairAgainWhenTheCertificateIsntTrusted() {
  let codes: [URLError.Code] = [
    .secureConnectionFailed, .serverCertificateUntrusted, .serverCertificateHasUnknownRoot,
    .serverCertificateHasBadDate, .serverCertificateNotYetValid, .clientCertificateRejected,
    .clientCertificateRequired,
  ]

  for code in codes {
    #expect(
      words(code)
        == VisorError(
          status: 0,
          message:
            "visor.example.com's certificate isn't one this phone trusts. Pair again from Add a phone in Visor's Settings.",
          kind: .untrusted))
  }
}

@Test func saysNothingForWhatWasCancelled() {
  #expect(words(.cancelled) == nil)
  #expect(VisorError.reaching("visor.example.com", failed: CancellationError()) == nil)
}

@Test func refusesOnlyWhatVisorTurnedDown() {
  for code in [URLError.Code.notConnectedToInternet, .timedOut, .cannotFindHost, .serverCertificateUntrusted] {
    #expect(words(code)?.refused == false, "\(code)")
  }

  #expect(VisorError.answered(503, message: nil, host: "mac.local").refused == false)
  #expect(VisorError.answered(429, message: nil, host: "mac.local").refused == false)
  #expect(VisorError.answered(401, message: "Invalid username or password.", host: "mac.local").refused)
  #expect(VisorError.answered(404, message: nil, host: "mac.local").refused)
}

@Test func keepsWhatVisorSaid() {
  let refused = VisorError(status: 404, message: "No such chat.")

  #expect(VisorError.reaching("visor.example.com", failed: refused) == refused)
}

@Test func saysVisorHadAProblemWhenItFails() {
  #expect(
    VisorError.answered(500, message: "Database is locked.", host: "mac.local").message
      == "Visor on mac.local had a problem (500): Database is locked.")
  #expect(
    VisorError.answered(502, message: nil, host: "mac.local").message == "Visor on mac.local had a problem (502).")
  #expect(VisorError.answered(404, message: "No such chat.", host: "mac.local").message == "No such chat.")
  #expect(VisorError.answered(404, message: nil, host: "mac.local").message == "Not Found")
}

@Test func wakesWhenTheNetworkComesBackOrChangesWay() {
  let wifi = NetworkPath(online: true, interfaces: ["en0"])
  let vpn = NetworkPath(online: true, interfaces: ["en0", "utun4"])
  let none = NetworkPath(online: false, interfaces: [])

  #expect(!wifi.wakes(from: nil))
  #expect(!wifi.wakes(from: wifi))
  #expect(wifi.wakes(from: none))
  #expect(vpn.wakes(from: wifi))
  #expect(wifi.wakes(from: vpn))
  #expect(!none.wakes(from: wifi))
}
