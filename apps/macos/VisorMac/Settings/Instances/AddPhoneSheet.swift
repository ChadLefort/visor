import CoreImage.CIFilterBuiltins
import SwiftUI
import VisorKit

struct AddPhoneSheet: View {
  @Environment(AppModel.self) private var app
  @State private var invite: PhoneInvite?
  @State private var problem: String?
  @State private var android = false

  var body: some View {
    DeskSheet("Add a phone", width: 460) {
      if let problem {
        Text(problem).foregroundStyle(Palette.red)
      } else {
        VStack(spacing: Space.lg) {
          DeskSegments(
            label: "Phone", selection: $android, choices: [(false, "iPhone or iPad"), (true, "Android or other")])

          qrCode.frame(minHeight: 244)

          if let invite { address(invite) }

          steps
        }
        .frame(maxWidth: .infinity)
      }
    }
    .task {
      guard let client = app.homeClient else { return }

      do {
        invite = try await client.invitePhone()
      } catch {
        problem = VisorError.reaching(client.host, failed: error)?.message
      }
    }
  }

  @ViewBuilder private var qrCode: some View {
    if let invite, let code = Self.code(invite.url) {
      Image(nsImage: code)
        .interpolation(.none)
        .resizable()
        .frame(width: 220, height: 220)
        .padding(Space.sm)
        .background(.white, in: .rect(cornerRadius: Space.rowRadius))
    } else {
      VStack(spacing: Space.sm) {
        LoadingRing()
        Text("Making a code…").foregroundStyle(Palette.muted)
      }
    }
  }

  private func address(_ invite: PhoneInvite) -> some View {
    VStack(spacing: Space.xxs) {
      Text(invite.url).font(.mono(.caption)).textSelection(.enabled)
      Text(
        "Certificate \(CertificateFingerprint.shown(invite.fingerprint)). The phone shows the same when it asks to trust Visor."
      )
      .font(.desk(.caption))
    }
    .foregroundStyle(Palette.muted)
    .multilineTextAlignment(.center)
  }

  private var steps: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      step("Scan it with the phone's camera.", symbol: "camera")
      step(
        android ? "Open it in Chrome." : "Open it in Safari: other browsers can't install profiles.",
        symbol: android ? "globe" : "safari")
      step(expiry, symbol: "clock")
    }
    .font(.system(size: 13))
    .foregroundStyle(Palette.muted)
  }

  private func step(_ text: String, symbol: String) -> some View {
    HStack(spacing: Space.xs) {
      Image(systemName: symbol).frame(width: 18).accessibilityHidden(true)
      Text(text)
    }
  }

  private var expiry: String {
    guard let invite else { return "Works once." }

    let expires = Date(timeIntervalSince1970: invite.until / 1000)

    return "Works once. Expires \(expires.formatted(date: .omitted, time: .shortened))."
  }

  private static func code(_ text: String) -> NSImage? {
    let filter = CIFilter.qrCodeGenerator()

    filter.message = Data(text.utf8)
    filter.correctionLevel = "M"

    guard let image = filter.outputImage, let cg = CIContext().createCGImage(image, from: image.extent) else {
      return nil
    }

    return NSImage(cgImage: cg, size: image.extent.size)
  }
}
