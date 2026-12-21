import SwiftUI
import VisorKit

struct FramePairSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let model: FrameSettingsModel
  let lan: Bool

  var body: some View {
    VStack(alignment: .leading, spacing: Space.lg) {
      HStack {
        Text("Pair a frame").font(.system(size: 18, weight: .semibold)).foregroundStyle(Palette.text)
        Spacer()
        Button("Done") { dismiss() }.buttonStyle(BoardButtonStyle(prominent: true))
      }

      if !lan {
        Text("Turn on Share on this network to pair a frame.")
          .font(.system(size: 13.5))
          .foregroundStyle(Palette.muted)
      } else if model.creatingSetup {
        HStack(spacing: Space.sm) {
          LoadingRing()
          Text("Making a setup code…").foregroundStyle(Palette.muted)
        }
      } else if let problem = model.setupProblem {
        Text(problem).font(.system(size: 13)).foregroundStyle(Palette.red)
      } else if let created = model.setup {
        TimelineView(.periodic(from: .now, by: 10)) { context in
          setupDetails(created, now: context.date)
        }
      }
    }
    .padding(Space.xl)
    .frame(width: 520)
    .task {
      if lan { await model.createSetup(app) }
    }
  }

  @ViewBuilder
  private func setupDetails(_ created: FrameSetupCreated, now: Date) -> some View {
    let expires = Date(timeIntervalSince1970: created.expiresAt / 1000)

    if expires <= now {
      Text("This setup code has expired. Make a new one to pair a frame.")
        .font(.system(size: 13))
        .foregroundStyle(Palette.muted)
    } else {
      FrameCopyCodeRow(
        title: "Setup command",
        code: created.command,
        note: "Run on the computer the frame is plugged into, with adb."
      )

      let caNote =
        created.ca.map {
          " The frame trusts Visor's certificate authority \(FrameFormatting.shortFingerprint($0)), so renewals need no new code."
        } ?? ""

      FrameCopyCodeRow(
        title: "Setup code",
        code: created.setup,
        note: "Works once. Expires \(expires.formatted(date: .omitted, time: .shortened)).\(caNote)"
      )
    }
  }
}

private struct FrameCopyCodeRow: View {
  let title: String
  let code: String
  let note: String
  @State private var copied = false

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      Text(title).font(.system(size: 13, weight: .medium)).foregroundStyle(Palette.text)

      HStack(spacing: Space.sm) {
        Text(code)
          .font(.mono(12))
          .foregroundStyle(Palette.text)
          .textSelection(.enabled)
          .lineLimit(2)
          .frame(maxWidth: .infinity, alignment: .leading)

        Button(copied ? "Copied" : "Copy", systemImage: copied ? "checkmark" : "doc.on.doc") {
          Clipboard.copy(code)
          copied = true
          Task {
            try? await Task.sleep(for: .seconds(2))
            copied = false
          }
        }
        .labelStyle(.iconOnly)
        .buttonStyle(QuietButtonStyle())
        .foregroundStyle(copied ? Palette.accent : Palette.muted)
        .frame(width: 28, height: 28)
        .hint(copied ? "Copied" : "Copy")
      }
      .padding(Space.sm)
      .background(Palette.bg.opacity(0.6), in: .rect(cornerRadius: 8))
      .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(CardLook.hairline))

      Text(note).font(.system(size: 12)).foregroundStyle(Palette.dim)
    }
  }
}
