import Foundation

public enum LoopbackAuthHTTPRequest: Sendable, Equatable {
  case incomplete
  case tooLarge
  case malformed
  case notFound
  case methodNotAllowed
  case missingParameters
  case callback(MobileAuthCallback)
}

public enum LoopbackAuthHTTP {
  public static let maxRequestBytes = 8_192

  private static let headerTerminator = Data([13, 10, 13, 10])

  public static func parse(_ data: Data, port: UInt16) -> LoopbackAuthHTTPRequest {
    guard let boundary = data.range(of: headerTerminator) else {
      return data.count >= maxRequestBytes ? .tooLarge : .incomplete
    }

    let head = data[..<boundary.lowerBound]

    guard head.count <= maxRequestBytes else { return .tooLarge }
    guard let text = String(data: head, encoding: .utf8) else { return .malformed }

    let lines = text.components(separatedBy: "\r\n")

    guard let requestLine = lines.first else { return .malformed }

    let parts = requestLine.split(separator: " ", omittingEmptySubsequences: false)

    guard parts.count == 3, parts[2].hasPrefix("HTTP/1.") else { return .malformed }

    let method = String(parts[0])
    let target = String(parts[1])

    guard validHost(in: lines.dropFirst(), port: port) else { return .malformed }

    guard target.hasPrefix("/"), !target.hasPrefix("//"),
      let components = URLComponents(string: "http://127.0.0.1:\(port)\(target)")
    else { return .malformed }

    guard components.path == MobileAuthCallback.loopbackPath else { return .notFound }

    guard method == "GET" else { return .methodNotAllowed }

    guard let callback = MobileAuthCallback(queryItems: components.queryItems ?? []) else {
      return .missingParameters
    }

    return .callback(callback)
  }

  public static func response(for outcome: LoopbackAuthHTTPRequest, theme: VisorTheme = .oneDark) -> Data {
    switch outcome {
    case .callback(.claim):
      htmlResponse(
        status: "200 OK",
        heading: "Signed in",
        message: "Signed in, you can close this tab and return to Visor.",
        eyeColor: paletteColor("accent", in: theme, fallback: "#4ec9b0"),
        theme: theme
      )
    case .callback(.error(let code)):
      htmlResponse(
        status: "200 OK",
        heading: "Sign-in didn't finish",
        message: errorPageMessage(for: code),
        eyeColor: paletteColor("red", in: theme, fallback: "#ff8e87"),
        theme: theme
      )
    case .missingParameters:
      htmlResponse(
        status: "400 Bad Request",
        heading: "Sign-in didn't finish",
        message: "Visor didn't receive a sign-in claim. Close this tab and try again in Visor.",
        eyeColor: paletteColor("red", in: theme, fallback: "#ff8e87"),
        theme: theme
      )
    case .notFound:
      plainResponse(status: "404 Not Found", body: "Not found.")
    case .methodNotAllowed:
      plainResponse(status: "405 Method Not Allowed", body: "Method not allowed.", extraHeaders: ["Allow: GET"])
    case .tooLarge:
      plainResponse(status: "431 Request Header Fields Too Large", body: "Request headers too large.")
    case .malformed, .incomplete:
      plainResponse(status: "400 Bad Request", body: "Bad request.")
    }
  }

  private static func validHost(in headerLines: ArraySlice<String>, port: UInt16) -> Bool {
    let allowed = Set(Contract.shared.mobileLoopbackCallback.hosts.map { "\($0.lowercased()):\(port)" })
    var matchedHost: String?

    for line in headerLines {
      guard let colon = line.firstIndex(of: ":") else { return false }

      let name = line[..<colon].trimmingCharacters(in: .whitespaces).lowercased()

      guard name == "host" else { continue }

      if matchedHost != nil { return false }

      matchedHost = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces).lowercased()
    }

    guard let matchedHost else { return false }

    return allowed.contains(matchedHost)
  }

  private static func errorPageMessage(for code: String) -> String {
    let detail =
      MobileAuthCallback.isKnownErrorCode(code)
      ? MobileAuthCallback.errorMessage(for: code)
      : "Return to Visor to see what happened."

    return "\(detail) You can close this tab and return to Visor."
  }

  private static func plainResponse(status: String, body: String, extraHeaders: [String] = []) -> Data {
    let payload = Data(body.utf8)
    let headers =
      [
        "HTTP/1.1 \(status)",
        "Content-Type: text/plain; charset=utf-8",
        "Content-Length: \(payload.count)",
        "Cache-Control: no-store",
        "Referrer-Policy: no-referrer",
        "X-Content-Type-Options: nosniff",
        "Connection: close",
      ] + extraHeaders

    return Data((headers.joined(separator: "\r\n") + "\r\n\r\n").utf8) + payload
  }

  private static func htmlResponse(
    status: String, heading: String, message: String, eyeColor: String, theme: VisorTheme
  ) -> Data {
    let html = landingHTML(heading: heading, message: message, eyeColor: eyeColor, theme: theme)
    let payload = Data(html.utf8)
    let csp =
      "default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; "
      + "base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    let headers = [
      "HTTP/1.1 \(status)",
      "Content-Type: text/html; charset=utf-8",
      "Content-Length: \(payload.count)",
      "Cache-Control: no-store",
      "Referrer-Policy: no-referrer",
      "Content-Security-Policy: \(csp)",
      "X-Content-Type-Options: nosniff",
      "Connection: close",
    ]

    return Data((headers.joined(separator: "\r\n") + "\r\n\r\n").utf8) + payload
  }

  private static func landingHTML(
    heading: String, message: String, eyeColor: String, theme: VisorTheme
  ) -> String {
    let bg = paletteColor("bg", in: theme, fallback: "#1b1f24")
    let card = paletteColor("panel", in: theme, fallback: "#282c34")
    let border = paletteColor("border", in: theme, fallback: "#3a404a")
    let text = paletteColor("text", in: theme, fallback: "#eceef2")
    let muted = paletteColor("muted", in: theme, fallback: "#afb6c5")
    let mascot = mascotSVG(eyeColor: eyeColor)

    return """
      <!doctype html>
      <html lang="en">
      <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width,initial-scale=1">
      <meta name="referrer" content="no-referrer">
      <title>\(escapeHTML(heading)) - Visor</title>
      <style>
      *{box-sizing:border-box}
      html,body{height:100%;margin:0;background:\(bg);color:\(text);font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text",sans-serif}
      body{display:flex;align-items:center;justify-content:center;padding:24px}
      main{width:100%;max-width:420px;background:\(card);border:1px solid \(border);border-radius:18px;padding:32px;text-align:center}
      .mark{display:inline-block;margin-bottom:16px}
      .wordmark{font-family:ui-monospace,"SF Mono",Menlo,monospace;font-size:13px;font-weight:300;letter-spacing:0.24em;color:\(muted);margin:0 0 18px}
      h1{margin:0 0 10px;font-size:20px;font-weight:600;line-height:1.3}
      p{margin:0;font-size:14px;line-height:1.5;color:\(muted)}
      </style>
      </head>
      <body>
      <main>
      <div class="mark">\(mascot)</div>
      <div class="wordmark">VISOR</div>
      <h1>\(escapeHTML(heading))</h1>
      <p>\(escapeHTML(message))</p>
      </main>
      </body>
      </html>
      """
  }

  private static func mascotSVG(eyeColor: String) -> String {
    let dimEye =
      RGB(hex: eyeColor)?.mixed(toward: RGB(red: 0, green: 0, blue: 0), by: 0.5).hex ?? eyeColor
    var rects: [String] = []

    for layer in MascotLayer.all {
      let fill: String? =
        switch layer.tone {
        case "glow": eyeColor
        case "glowdim": dimEye
        default: layer.color.flatMap(RGB.init(hex:))?.hex
        }

      guard let fill else { continue }

      for run in layer.runs where run.count == 3 {
        rects.append("<rect x=\"\(run[0])\" y=\"\(run[1])\" width=\"\(run[2])\" height=\"1\" fill=\"\(fill)\"/>")
      }
    }

    return "<svg viewBox=\"0 0 64 64\" width=\"64\" height=\"64\" shape-rendering=\"crispEdges\" aria-hidden=\"true\">"
      + rects.joined() + "</svg>"
  }

  private static func paletteColor(_ key: String, in theme: VisorTheme, fallback: String) -> String {
    theme.hex(key).flatMap(RGB.init(hex:))?.hex ?? fallback
  }

  private static func escapeHTML(_ text: String) -> String {
    text
      .replacingOccurrences(of: "&", with: "&amp;")
      .replacingOccurrences(of: "<", with: "&lt;")
      .replacingOccurrences(of: ">", with: "&gt;")
      .replacingOccurrences(of: "\"", with: "&quot;")
      .replacingOccurrences(of: "'", with: "&#39;")
  }
}
