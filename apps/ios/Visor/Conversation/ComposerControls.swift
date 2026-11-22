import SwiftUI
import VisorKit

/// The resting composer every screen shares: a slim glass field with the mic, which opens into the
/// card when touched, and beside it Ask Visor, which brings up Sentinel to talk. Home leaves Ask
/// Visor to the Sentinel button beside the tabs.
struct ComposerInput: View {
  @Environment(AppModel.self) private var app
  let placeholder: String
  var asks = true
  let write: () -> Void
  let dictate: () -> Void

  var body: some View {
    HStack(spacing: 10) {
      field

      if asks {
        Button {
          app.sentinelOpen = true
        } label: {
          // Sentinel, as on the button beside the tabs.
          SentinelMark().frame(width: 26).frame(width: 48, height: 48).contentShape(.circle)
        }
        .foregroundStyle(Palette.accent)
        .glassEffect(Palette.glass.interactive(), in: .circle)
        .accessibilityLabel("Ask Visor")
      }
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

/// The open card every composer shares: the field over attach, a shell button where one has a use,
/// and the composer's chips, like its model, on the left, and the mic with Send, or Stop while Visor
/// works and there's nothing to send, on the right.
struct ComposerCard: View {
  @Binding var text: String
  var focused: FocusState<Bool>.Binding
  let placeholder: String
  var mono = false
  let dictation: Dictation
  let canSend: Bool
  var working = false
  var shellOn = false
  /// What the shell button says, where it means something else, like going back to a terminal.
  var shellLabel: String?
  let attach: () -> Void
  var shell: (() -> Void)?
  /// The model, rings and the like, in the card's bottom row as the web's composer has them.
  var chips: AnyView?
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
            ComposerGlyph.shell, shellLabel ?? (shellOn ? "Back to a message" : "Run a shell command"),
            tint: shellOn ? Palette.accent : Palette.text, shell)
        }

        if let chips {
          chips.frame(maxWidth: .infinity, alignment: .leading)
        } else {
          Spacer(minLength: 8)
        }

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

/// A row of chips, like a composer's model and rings, that scrolls sideways when they don't fit. A side
/// with more past it fades out rather than cutting a chip off.
struct ComposerChips<Content: View>: View {
  @ViewBuilder let content: () -> Content
  @State private var more = (before: false, after: false)

  var body: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: 6) { content() }.padding(.horizontal, 2)
    }
    .onScrollGeometryChange(for: Bool.self) {
      $0.contentOffset.x > 1
    } action: { _, before in
      more.before = before
    }
    .onScrollGeometryChange(for: Bool.self) {
      $0.contentOffset.x + $0.containerSize.width < $0.contentSize.width - 1
    } action: { _, after in
      more.after = after
    }
    .mask {
      HStack(spacing: 0) {
        LinearGradient(colors: [.clear, .black], startPoint: .leading, endPoint: .trailing)
          .frame(width: more.before ? 20 : 0)
        Color.black
        LinearGradient(colors: [.black, .clear], startPoint: .leading, endPoint: .trailing)
          .frame(width: more.after ? 28 : 0)
      }
    }
    .animation(.easeOut(duration: 0.15), value: more.before)
    .animation(.easeOut(duration: 0.15), value: more.after)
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
    .fixedSize()
    .glassEffect(Palette.glass.interactive(), in: .capsule)
    .contentShape(.capsule)
  }
}

/// The replies the agent offered, above the resting composer: headed by the question they answer, or
/// plainly for an offer from before it gave one, as the web's card shows them. Dismissed, they stay
/// gone for this offer only.
struct ReplyChips: View {
  let offer: SuggestedReplies
  let pick: (String) -> Void
  @State private var dismissed = false

  var body: some View {
    if !dismissed {
      VStack(alignment: .leading, spacing: 10) {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
          Image(systemName: "arrowshape.turn.up.left").font(.subheadline).foregroundStyle(Palette.accent)
          Text(offer.question ?? "Suggested replies")
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(Palette.text)
            .frame(maxWidth: .infinity, alignment: .leading)

          Button("Dismiss suggested replies", systemImage: "xmark") {
            withAnimation(.snappy) { dismissed = true }
          }
          .labelStyle(.iconOnly)
          .font(.footnote.weight(.semibold))
          .foregroundStyle(Palette.dim)
          .frame(width: 44, height: 44)
          .contentShape(.rect)
          .padding(.vertical, -14)
          .padding(.trailing, -10)
        }

        WrappingRow(spacing: 6) {
          ForEach(offer.replies, id: \.self) { reply in
            Button {
              pick(reply)
            } label: {
              Text(reply)
                .font(.subheadline.weight(.medium))
                .foregroundStyle(Palette.text)
                .multilineTextAlignment(.leading)
                .padding(.horizontal, 12)
                .frame(minHeight: 44)
                .background(Palette.panelDark, in: .rect(cornerRadius: 10))
                .overlay(RoundedRectangle(cornerRadius: 10).stroke(Palette.borderSubtle))
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
          }
        }
      }
      .padding(12)
      .panel(radius: 18)
      .overlay(RoundedRectangle(cornerRadius: 18).stroke(Palette.border))
      .accessibilityElement(children: .contain)
      .accessibilityLabel("Suggested replies")
    }
  }
}
