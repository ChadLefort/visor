#if DEBUG
  import AppKit
  import CoreGraphics
  import Foundation
  import VisorKit

  enum ComposerClipDemo {
    static let panels: Set<String> = ["composer-clips", "composer-clips-overflow"]

    static func seed(
      panel: String, conversation: String, files: inout [UploadedFile], images: inout [ImageAttachment],
      quote: inout String?
    ) {
      guard panels.contains(panel) else { return }

      quote = "Updated redirectAfterLogin in src/login.ts to fall back to /."
      images = [
        render(width: 240, height: 180, accent: (0.31, 0.79, 0.69), variant: .dashboard),
        render(width: 240, height: 180, accent: (0.69, 0.51, 0.96), variant: .chart),
      ]
      .compactMap { $0 }

      var demoFiles = [
        file(id: "0123456789abcdef0123456789abcdef", name: "AuthCardLayout.tsx", size: 4320)
      ]

      if panel == "composer-clips-overflow" {
        demoFiles += [
          file(id: "1123456789abcdef0123456789abcdef", name: "schema.sql", size: 12_840),
          file(id: "2123456789abcdef0123456789abcdef", name: "release-notes.md", size: 2150),
          file(id: "3123456789abcdef0123456789abcdef", name: "Package.swift", size: 1920),
        ]
      }

      files = demoFiles.compactMap { $0 }

      let picks = PendingPicks.shared

      if picks.items(conversation).isEmpty {
        let loginShot = pngBase64(width: 280, height: 180, accent: (0.34, 0.61, 0.84), variant: .login)

        if let shot = loginShot,
          let pagePick = browserPick(
            kind: "view", url: "http://localhost:3000/login", title: "Sign in · Aperture", image: shot,
            box: nil, element: nil)
        {
          _ = picks.add(pagePick, to: conversation)
        }

        if let shot = loginShot,
          let elementPick = browserPick(
            kind: "element", url: "http://localhost:3000/login", title: "Sign in · Aperture", image: shot,
            box: (24, 114, 232, 34),
            element: (
              selector: "main > form.auth-card > button.primary",
              html: "<button class=\"primary\">Sign in</button>",
              text: "Sign in",
              file: "/src/components/LoginForm.tsx:42"
            ))
        {
          _ = picks.add(elementPick, to: conversation)
        }

        if panel == "composer-clips-overflow", let shot = loginShot,
          let extraPick = browserPick(
            kind: "element", url: "http://localhost:3000/settings", title: "Settings · Aperture", image: shot,
            box: (18, 18, 244, 28),
            element: (
              selector: "header.top-nav > nav.tabs",
              html: "<nav class=\"tabs\">General</nav>",
              text: "General",
              file: "/src/components/TopNav.tsx:18"
            ))
        {
          _ = picks.add(extraPick, to: conversation)
        }
      }
    }

    private enum Variant {
      case dashboard, chart, login
    }

    private static func file(id: String, name: String, size: Double) -> UploadedFile? {
      let json = #"{"id":"\#(id)","name":"\#(name)","size":\#(size),"path":"/tmp/uploads/\#(id)/\#(name)"}"#

      return try? JSONDecoder().decode(UploadedFile.self, from: Data(json.utf8))
    }

    private static func browserPick(
      kind: String, url: String, title: String, image: String,
      box: (x: Double, y: Double, width: Double, height: Double)?,
      element: (selector: String, html: String, text: String, file: String)?
    ) -> BrowserPick? {
      var body: [String: Any] = [
        "kind": kind,
        "url": url,
        "title": title,
        "image": image,
        "size": ["width": 280.0, "height": 180.0],
      ]

      if let box {
        body["box"] = ["x": box.x, "y": box.y, "width": box.width, "height": box.height]
      }

      if let element {
        body["element"] = [
          "selector": element.selector,
          "html": element.html,
          "text": element.text,
          "styles": ["display": "flex", "border-radius": "8px"],
          "source": ["framework": "React", "components": ["AuthCard", "LoginForm"], "file": element.file],
        ]
      }

      guard let data = try? JSONSerialization.data(withJSONObject: body) else { return nil }

      return try? JSONDecoder().decode(BrowserPick.self, from: data)
    }

    private static func render(
      width: Int, height: Int, accent: (CGFloat, CGFloat, CGFloat), variant: Variant
    ) -> ImageAttachment? {
      pngBase64(width: width, height: height, accent: accent, variant: variant).map {
        ImageAttachment(mimeType: "image/png", data: $0)
      }
    }

    private static func pngBase64(
      width: Int, height: Int, accent: (CGFloat, CGFloat, CGFloat), variant: Variant
    ) -> String? {
      guard let space = CGColorSpace(name: CGColorSpace.sRGB),
        let context = CGContext(
          data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: space,
          bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
      else { return nil }

      let bounds = CGRect(x: 0, y: 0, width: width, height: height)

      context.setFillColor(red: 0.11, green: 0.13, blue: 0.16, alpha: 1)
      context.fill(bounds)
      drawMockup(in: context, bounds: bounds, accent: accent, variant: variant)

      guard let image = context.makeImage(),
        let data = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:])
      else { return nil }

      return data.base64EncodedString()
    }

    private static func drawMockup(
      in context: CGContext, bounds: CGRect, accent: (CGFloat, CGFloat, CGFloat), variant: Variant
    ) {
      let width = bounds.width
      let height = bounds.height

      context.setFillColor(red: 0.16, green: 0.18, blue: 0.22, alpha: 1)
      context.fill(CGRect(x: 14, y: 14, width: width - 28, height: height - 28))

      switch variant {
      case .dashboard:
        context.setFillColor(red: accent.0, green: accent.1, blue: accent.2, alpha: 0.92)
        context.fill(CGRect(x: 26, y: height - 48, width: 88, height: 14))
        context.setFillColor(red: 0.24, green: 0.27, blue: 0.33, alpha: 1)
        context.fill(CGRect(x: 26, y: 74, width: width - 52, height: 36))
        context.fill(CGRect(x: 26, y: 28, width: (width - 62) / 2, height: 36))
        context.setFillColor(red: accent.0, green: accent.1, blue: accent.2, alpha: 0.45)
        context.fill(CGRect(x: 36 + (width - 62) / 2, y: 28, width: (width - 62) / 2, height: 36))
      case .chart:
        let heights: [CGFloat] = [36, 62, 48, 86, 72, 98, 64]

        for (index, bar) in heights.enumerated() {
          let x = 28 + CGFloat(index) * 28

          context.setFillColor(
            red: accent.0, green: accent.1, blue: accent.2, alpha: index == 5 ? 0.95 : 0.48)
          context.fill(CGRect(x: x, y: 28, width: 18, height: bar))
        }
      case .login:
        context.setFillColor(red: 0.22, green: 0.25, blue: 0.30, alpha: 1)
        context.fill(CGRect(x: 28, y: height - 56, width: width - 56, height: 22))
        context.fill(CGRect(x: 28, y: height - 88, width: width - 56, height: 22))
        context.setFillColor(red: accent.0, green: accent.1, blue: accent.2, alpha: 0.95)
        context.fill(CGRect(x: 28, y: 32, width: width - 56, height: 28))
      }
    }
  }
#endif
