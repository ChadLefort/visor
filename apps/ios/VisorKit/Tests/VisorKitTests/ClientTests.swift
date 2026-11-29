import Foundation
import Testing

@testable import VisorKit

@Test func escapesWhatAQueryWouldOtherwiseSplitOn() {
  #expect(
    VisorClient.path("/api/code/tree", ["folder": "/work/R&D notes", "timeZone": "Etc/GMT+5"])
      == "/api/code/tree?folder=%2Fwork%2FR%26D%20notes&timeZone=Etc%2FGMT%2B5")
  #expect(VisorClient.escape("a=b") == "a%3Db")
}

@Test func handsAWebViewTheSessionForThePagesItShows() throws {
  let server = try #require(Server.parse("https://visor.example.com"))
  let signedIn = VisorClient(server: server, cookie: SessionCookie(name: "__Secure-session_token", value: "abc"))
  let url = try #require(URL(string: "https://visor.example.com/code?phone=true"))
  let cookie = try #require(signedIn.webCookie(for: url))

  #expect(cookie.name == "__Secure-session_token")
  #expect(cookie.value == "abc")
  #expect(cookie.domain == "visor.example.com")
  #expect(cookie.isSecure)
  #expect(cookie.isHTTPOnly)
  #expect(VisorClient(server: server, cookie: nil).webCookie(for: url) == nil)
}

@Test func sendsTheSessionOnlyToItsOwnVisor() throws {
  let server = try #require(Server.parse("https://visor.example.com"))
  let client = VisorClient(server: server, cookie: SessionCookie(name: "visor.session_token", value: "abc"))

  #expect(
    try client.request("/api/tickets/TEST-1").url?.absoluteString == "https://visor.example.com/api/tickets/TEST-1")
  #expect(try client.request("/api/search?q=..").url?.query() == "q=..")

  for path in [
    "https://elsewhere.example/api/session", "//elsewhere.example/api/session", "https://visor.example.com:8443/api",
    "/api/tickets/../auth/sign-out", "/api/tickets/%2e%2E/x", "/api/./tickets", "/api/tickets/..",
  ] {
    #expect(throws: URLError.self, "\(path)") { try client.request(path) }
  }
}

@Test func trustsTheVisorCAOnlyForVisorsOwnHosts() {
  let authority = Data("fixture CA".utf8)
  let hosts: Set<String> = ["visor-mac.local", "app.visor-mac.local"]

  #expect(ServerTrust.anchor(authority, forHost: "visor-mac.local", in: hosts) == authority)
  #expect(ServerTrust.anchor(authority, forHost: "APP.visor-mac.local", in: hosts) == authority)
  #expect(ServerTrust.anchor(authority, forHost: "bank.example", in: hosts) == nil)
  #expect(ServerTrust.anchor(authority, forHost: "visor-mac.local.example", in: hosts) == nil)
}

@Test func parsesServerAddresses() {
  #expect(Server.parse("visor.example.com")?.origin.absoluteString == "https://visor.example.com")
  #expect(Server.parse("http://127.0.0.1:3142/chat")?.origin.absoluteString == "http://127.0.0.1:3142")
  #expect(Server.parse("http://localhost:3142")?.origin.absoluteString == "http://localhost:3142")
  #expect(Server.parse("ftp://nope") == nil)
}

@Test(arguments: ["http://192.168.1.20:3141", "http://visor-mac.local:3141", "http://visor.example.com"])
func refusesPlainHttpOffThisIPhone(address: String) throws {
  #expect(Server.parse(address) == nil)
  #expect(!Server(origin: try #require(URL(string: address))).staysPrivate)
}

// Link-local counts as this network too, since it can't route off it.
@Test(arguments: [
  "http://192.168.1.20:3141", "http://10.0.0.4:3141", "http://172.16.0.9:3141", "http://169.254.1.2:3141",
  "http://visor-mac.local:3141",
])
func takesPlainHttpOnThisNetworkOnlyInDemoMode(address: String) {
  #expect(Server.parseDemo(address)?.origin.absoluteString == address)
  #expect(Server.parse(address) == nil)
}

@Test(arguments: [
  "http://visor.example.com", "http://8.8.8.8:3141", "http://172.32.0.1:3141", "http://100.64.0.1:3141",
  "http://mac.tail1234.ts.net:3141", "http://visor-mac:3141",
])
func refusesPlainHttpOffThisNetworkInDemoMode(address: String) {
  #expect(Server.parseDemo(address) == nil)
}

@Test func takesInDemoModeWhatItTakesElsewhere() {
  #expect(Server.parseDemo("http://127.0.0.1:3142")?.origin.absoluteString == "http://127.0.0.1:3142")
  #expect(Server.parseDemo("visor.example.com")?.origin.absoluteString == "https://visor.example.com")
}
