import CoreImage.CIFilterBuiltins
import SwiftUI
import VisorKit

struct AddPhoneSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  @State private var invite: PhoneInvite?
  @State private var problem: String?
  @State private var android = false

  var body: some View {
    VStack(spacing: Space.lg) {
      Text("Add a Phone").font(.title2.weight(.semibold))

      DeskSegments(
        label: "Phone", selection: $android, choices: [(false, "iPhone or iPad"), (true, "Android or other")])

      Group {
        if let invite, let code = Self.code(invite.url) {
          Image(nsImage: code)
            .interpolation(.none)
            .resizable()
            .frame(width: 220, height: 220)
            .padding(Space.sm)
            .background(.white, in: .rect(cornerRadius: Space.rowRadius))
        } else if let problem {
          Text(problem).foregroundStyle(Palette.red).multilineTextAlignment(.center)
        } else {
          VStack(spacing: Space.sm) {
            LoadingRing()
            Text("Making a code…").font(.system(size: 13)).foregroundStyle(Palette.muted)
          }
        }
      }
      .frame(minHeight: 244)

      if let invite {
        VStack(spacing: Space.xxs) {
          Text(invite.url).font(.mono(12)).textSelection(.enabled).foregroundStyle(Palette.muted)
          Text(
            "Certificate \(CertificateFingerprint.shown(invite.fingerprint)). The phone shows the same when it asks to trust Visor."
          )
          .font(.system(size: 12))
          .foregroundStyle(Palette.muted)
        }
        .multilineTextAlignment(.center)
      }

      VStack(alignment: .leading, spacing: Space.xxs) {
        Label("Scan it with the phone's camera.", systemImage: "camera")
        Label(
          android ? "Open it in Chrome." : "Open it in Safari: other browsers can't install profiles.",
          systemImage: android ? "globe" : "safari")
        Label(expiry, systemImage: "clock")
      }
      .font(.system(size: 13))
      .foregroundStyle(Palette.muted)

      HStack {
        Spacer()
        Button("Done") { dismiss() }.keyboardShortcut(.defaultAction)
      }
    }
    .padding(Space.xxl)
    .frame(width: 480)
    .task {
      guard let client = app.homeClient else { return }

      do {
        invite = try await client.invitePhone()
      } catch {
        problem = VisorError.reaching(client.host, failed: error)?.message
      }
    }
  }

  private var expiry: String {
    guard let invite else { return "Works once." }

    let minutes = max(0, Int((invite.until / 1000 - Date.now.timeIntervalSince1970) / 60))

    return "Works once, for \(minutes) minutes."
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
