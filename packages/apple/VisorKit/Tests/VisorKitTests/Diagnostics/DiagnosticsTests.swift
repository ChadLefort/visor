import Foundation
import Testing

@testable import VisorKit

@Suite(.serialized)
struct DiagnosticsTests {
  @Test func safePathStripsQueryStringsAndFragments() {
    #expect(Log.safePath("/api/auth/linked?claim=secret-token&next=/home") == "/api/auth/linked")
    #expect(Log.safePath("/api/tickets/AP-123/events?cursor=42#top") == "/api/tickets/AP-123/events")
    #expect(Log.safePath("https://user:pass@visor.example.com/api/chats?token=abc#frag") == "/api/chats")
    #expect(Log.safePath("https://visor.example.com?token=abc") == "/")
    #expect(Log.safePath("") == "/")
  }

  @Test func safePathFromURLDropsQueryAndHost() {
    let url = URL(string: "https://visor.example.com/api/sites/open?ticket=top-secret")

    #expect(Log.safePath(url) == "/api/sites/open")
    #expect(Log.safePath(nil as URL?) == "/")
  }

  @Test func areaExtractsRouteGroupWithoutIds() {
    #expect(Log.area(forPath: "/api/tickets/AP-42/approve?force=1") == "tickets")
    #expect(Log.area(forPath: "/api/events") == "events")
    #expect(Log.area(forPath: "/health") == "health")
    #expect(Log.area(forPath: "/") == "api")
  }

  @Test func errorTypeClassifiesWithoutLeakingPayloads() {
    let server = VisorError(status: 503, message: "secret token sk-12345 failed", kind: .server)
    let keychain = KeychainRefused(status: errSecAuthFailed)
    let urlError = URLError(.notConnectedToInternet)

    #expect(Log.errorType(server) == "VisorError.server(503)")
    #expect(Log.errorType(keychain) == "KeychainRefused(\(errSecAuthFailed))")
    #expect(Log.errorType(urlError) == "URLError(\(URLError.notConnectedToInternet.rawValue))")
    #expect(Log.errorType(CancellationError()) == "CancellationError")
  }

  @Test func logExportFiltersToSubsystemAndFormatsLines() {
    let base = Date(timeIntervalSince1970: 1_700_000_000)
    let entries = [
      LogEntry(date: base, subsystem: "com.apple.network", category: "boringssl", level: .info, message: "noise"),
      LogEntry(
        date: base.addingTimeInterval(1),
        subsystem: "com.visor.ios.mac",
        category: "Network",
        level: .error,
        message: "GET /api/tickets failed 500"
      ),
      LogEntry(
        date: base.addingTimeInterval(2),
        subsystem: "com.visor.ios",
        category: "Auth",
        level: .info,
        message: "other app"
      ),
      LogEntry(
        date: base.addingTimeInterval(3),
        subsystem: "com.visor.ios.mac",
        category: "Stream",
        level: .info,
        message: "connected /api/events"
      ),
    ]

    let filtered = LogExport.filter(entries, subsystem: "com.visor.ios.mac")

    #expect(filtered.count == 2)
    #expect(filtered.map(\.category) == ["Network", "Stream"])

    let text = LogExport.format(entries, subsystem: "com.visor.ios.mac", minutes: 15, metadata: ["App": "1.0"])

    #expect(text.contains("Subsystem: com.visor.ios.mac"))
    #expect(text.contains("Entries: 2"))
    #expect(text.contains("[ERROR] [Network] GET /api/tickets failed 500"))
    #expect(text.contains("[INFO] [Stream] connected /api/events"))
    #expect(!text.contains("boringssl"))
    #expect(!text.contains("other app"))
  }

  @Test func diagnosticsForwardsFailuresAndBreadcrumbsAndSkipsCancellationAndLostConnections() {
    // Suites run side by side and share the one hook, so this keeps to its own area.
    let area = "diagnostics-tests"
    let failures = Shared<[DiagnosticFailure]>([])
    let breadcrumbs = Shared<[DiagnosticBreadcrumb]>([])

    Diagnostics.configure(
      onFailure: { if $0.area == area { failures.value.append($0) } },
      onBreadcrumb: { if $0.data["to"] == area { breadcrumbs.value.append($0) } }
    )
    defer { Diagnostics.configure(onFailure: nil, onBreadcrumb: nil) }

    Diagnostics.recordError(CancellationError(), category: .network, area: area)
    Diagnostics.recordError(VisorError.unreachable("visor.example.com"), category: .network, area: area)
    Diagnostics.recordError(VisorError.offline, category: .stream, area: area)
    #expect(failures.value.isEmpty)

    Diagnostics.recordError(
      VisorError(status: 502, message: "bad gateway", kind: .server),
      category: .network,
      area: area,
      context: "GET /api/tickets"
    )
    Diagnostics.breadcrumb(.navigation, "place", data: ["to": area])

    let recordedFailures = failures.value
    let recordedCrumbs = breadcrumbs.value

    #expect(recordedFailures.count == 1)
    #expect(recordedFailures.first?.category == .network)
    #expect(recordedFailures.first?.code == 502)

    #expect(recordedCrumbs.count == 1)
    #expect(recordedCrumbs.first?.category == .navigation)
  }
}
