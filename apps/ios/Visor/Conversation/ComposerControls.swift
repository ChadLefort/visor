import SwiftUI

/// The resting composer every screen shares: a slim glass field with the mic, which opens into the
/// card when touched, and beside it Ask Visor, which brings up Sentinel to talk.
struct ComposerInput: View {
  @Environment(AppModel.self) private var app
  let placeholder: String
  let write: () -> Void
  let dictate: () -> Void

  var body: some View {
    HStack(spacing: 10) {
      field

      Button {
        app.sentinelOpen = true
      } label: {
        ComposerGlyph(symbol: "waveform").frame(width: 48, height: 48).contentShape(.circle)
      }
      .foregroundStyle(Palette.accent)
      .glassEffect(Palette.glass.interactive(), in: .circle)
      .accessibilityLabel("Ask Visor")
    }
  }

  private var field: some View {
    HStack(spacing: 4) {
      Button(action: write) {
        Text(placeholder)
          .foregroundStyle(Palette.dim)
          .lineLimit(1)
          .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
          .padding(.leading, 18)
          .contentShape(.rect)
      }
      .accessibilityLabel("Write a message")
      .accessibilityIdentifier("composer-field")

      Button(action: dictate) {
        ComposerGlyph(symbol: "mic").frame(width: 46, height: 48).contentShape(.rect)
      }
      .foregroundStyle(Palette.text)
      .accessibilityLabel("Dictate")
    }
    .padding(.trailing, 4)
    .glassEffect(Palette.glass.interactive(), in: .capsule)
  }
}

/// The open card every composer shares: the field over attach and shell on the left, and the mic
/// with Send, or Stop while Visor works and there's nothing to send, on the right.
struct ComposerCard: View {
  @Binding var text: String
  var focused: FocusState<Bool>.Binding
  let placeholder: String
  var mono = false
  let dictation: Dictation
  let canSend: Bool
  var working = false
  var shellOn = false
  let attach: () -> Void
  var shell: (() -> Void)?
  let send: () -> Void
  var stop: () -> Void = {}

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      TextField(placeholder, text: $text, prompt: Text(placeholder).foregroundStyle(Palette.dim), axis: .vertical)
        .lineLimit(1...6)
        .font(mono ? .mono(16) : .body)
        .focused(focused)
        .padding(.horizontal, 6)
        .padding(.top, 8)

      HStack(spacing: 2) {
        icon("plus", "Add attachment", tint: Palette.text, attach)

        if let shell {
          icon(
            ComposerGlyph.shell, shellOn ? "Back to a message" : "Run a shell command",
            tint: shellOn ? Palette.accent : Palette.text, shell)
        }

        Spacer(minLength: 8)

        icon(
          dictation.listening ? "mic.fill" : "mic", dictation.listening ? "Stop dictating" : "Dictate",
          tint: dictation.listening ? Palette.accent : Palette.text
        ) { dictation.toggle(into: $text) }

        if working && !canSend {
          Button("Stop", systemImage: "stop.fill", action: stop)
            .labelStyle(.iconOnly)
            .font(.footnote.weight(.bold))
            .foregroundStyle(Palette.bg)
            .frame(width: 40, height: 40)
            .background(Palette.text, in: .circle)
        } else {
          SendButton(enabled: canSend, action: send)
        }
      }
    }
    .padding(.horizontal, 10)
    .padding(.vertical, 8)
    .composerSurface()
  }

  private func icon(_ symbol: String, _ label: String, tint: Color, _ action: @escaping () -> Void) -> some View {
    Button(action: action) {
      ComposerGlyph(symbol: symbol).frame(width: 42, height: 40).contentShape(.rect)
    }
    .foregroundStyle(tint)
    .accessibilityLabel(label)
  }
}

/// A composer button's icon: an SF Symbol, or for shell mode a bare prompt, as the desktop app draws it.
struct ComposerGlyph: View {
  static let shell = ">_"

  let symbol: String

  var body: some View {
    if symbol == Self.shell {
      Text(Self.shell).font(.mono(17, weight: .semibold)).tracking(-1)
    } else {
      Image(systemName: symbol).font(.system(size: 19, weight: .regular))
    }
  }
}

/// Send: the accent's native prominent glass while there's something to send.
struct SendButton: View {
  let enabled: Bool
  let action: () -> Void
  @State private var sent = 0

  var body: some View {
    Button {
      sent += 1
      action()
    } label: {
      Image(systemName: "arrow.up").font(.body.weight(.semibold)).frame(width: 22, height: 26)
    }
    .buttonStyle(.glassProminent)
    .buttonBorderShape(.circle)
    .tint(enabled ? Palette.accent : Palette.panelLight)
    .foregroundStyle(enabled ? Palette.onAccent : Palette.dim)
    .disabled(!enabled)
    .sensoryFeedback(.impact(weight: .light), trigger: sent)
    .accessibilityLabel("Send")
  }
}

/// The thin row of chips above the composer: model, thinking and, for a new chat, its folder.
struct ComposerChips<Content: View>: View {
  @ViewBuilder let content: () -> Content

  var body: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: 6) { content() }.padding(.horizontal, 2)
    }
  }
}

struct ChipLabel: View {
  let title: String
  let systemImage: String?
  var mono = false
  var active = false

  init(_ title: String, systemImage: String? = nil, mono: Bool = false, active: Bool = false) {
    self.title = title
    self.systemImage = systemImage
    self.mono = mono
    self.active = active
  }

  var body: some View {
    HStack(spacing: 5) {
      if let systemImage { Image(systemName: systemImage).font(.caption) }
      Text(title).font(mono ? .mono(12) : .caption.weight(.medium)).lineLimit(1)
    }
    .foregroundStyle(active ? Palette.accent : Palette.muted)
    .padding(.horizontal, 10)
    .frame(minHeight: 30)
    .glassEffect(Palette.glass.interactive(), in: .capsule)
    .contentShape(.capsule)
  }
}

struct SuggestedReplies: View {
  let replies: [String]
  let pick: (String) -> Void

  var body: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: 8) {
        ForEach(replies, id: \.self) { reply in
          Button(reply) { pick(reply) }
            .font(.subheadline.weight(.medium))
            .buttonStyle(.glass)
        }
      }
      .padding(.horizontal, 4)
    }
  }
}
