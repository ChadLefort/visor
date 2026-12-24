#if DEBUG
  import AppKit
  import VisorKit

  // oxlint-disable-next-line visor/comments -- the bench passes Chromium its fake devices, so macOS never asks
  /// What pages that ask for the microphone and camera are told, on pages the bench serves and with Chromium's fake
  /// devices.
  extension BenchScript {
    private var session: BrowserSession { BrowserPlace.shared.model.session }

    func browserMedia(page: URL) async throws -> [String: Any] {
      guard CEFRuntime.shared.isBundled else { throw BenchFailure("The bench's app has no Chromium.") }

      guard let client = app.client else { throw BenchFailure("Not connected to the demo.") }

      let reach = BrowserReach(client: client, linkedHosts: app.group.hosts)

      app.show(Place.sites.path)
      try await frames.until("Chromium didn't start.", within: 60) { self.session.shown?.browserReady == true }

      var told: [String: String] = [:]

      for asks in ["microphone", "camera", "microphone&camera", "microphone&frame"] {
        let tab = session.add(reach, url: URL(string: "/media?\(asks)", relativeTo: page)?.absoluteURL)

        try await rest(3)
        told[asks] = tab.title ?? "nothing"
        session.close(tab.id)
      }

      return ["told": told]
    }
  }
#endif
