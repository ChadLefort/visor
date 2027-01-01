import SwiftUI

struct PageIconButtonStyle: ButtonStyle {
  static let gap: CGFloat = 5
  @State private var hovering = false

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .labelStyle(.iconOnly)
      .font(.desk(.body))
      .foregroundStyle(hovering || configuration.isPressed ? Palette.text : Palette.muted)
      .frame(width: ControlHeight.regular, height: ControlHeight.regular)
      .background(Palette.text.opacity(hovering ? 0.06 : 0), in: .rect(cornerRadius: 8))
      .contentShape(.rect(cornerRadius: 8))
      .onHover { hovering = $0 }
      .padding(.horizontal, Self.gap)
  }
}

struct PageSearch<Tools: View, Covered: View>: View {
  private static var width: CGFloat { 240 }

  let prompt: String
  @Binding var text: String
  var staysOpen = false
  var identifier = "search"
  var submit: () -> Void = {}
  @ViewBuilder let tools: Tools
  @ViewBuilder let covering: Covered
  @State private var open = false
  @State private var requestingFocus = false
  @FocusState private var focused: Bool

  var body: some View {
    let shown = open || staysOpen || !text.isEmpty

    HStack(spacing: Space.xs) {
      if Covered.self != EmptyView.self {
        HStack(spacing: 0) {
          covering
          Spacer(minLength: 0)
        }
        .frame(minHeight: ControlHeight.regular)
        .opacity(shown ? 0 : 1)
        .allowsHitTesting(!shown)
        .accessibilityHidden(shown)
        .overlay(alignment: .trailing) { if shown { field(width: nil) } }
      } else if shown {
        field(width: Self.width)
      }

      HStack(spacing: 0) {
        if !staysOpen {
          Button(shown ? "Close search" : prompt, systemImage: shown ? "xmark" : "magnifyingglass") {
            if shown { close() } else { open = true }
          }
          .hint(shown ? "Close search" : prompt)
        }

        tools
      }
      .pageToolGroup()
    }
    .animation(DeskMotion.panel(), value: shown)
  }

  private func field(width: CGFloat?) -> some View {
    DeskSearchField(
      prompt: prompt, text: $text, width: width, focusRequest: $requestingFocus, identifier: identifier,
      clears: staysOpen
    )
    .verbatimInput()
    .focused($focused)
    .onSubmit(submit)
    .onExitCommand(perform: close)
    .onAppear { requestingFocus = true }
    .onChange(of: focused) { if !focused, text.isEmpty { open = false } }
    .transition(DeskMotion.still ? AnyTransition.opacity : AnyTransition(Unfold(fills: width == nil)))
  }

  private func close() {
    text = ""
    open = false
  }
}

extension PageSearch where Covered == EmptyView {
  init(
    prompt: String, text: Binding<String>, staysOpen: Bool = false, submit: @escaping () -> Void = {},
    @ViewBuilder tools: () -> Tools
  ) {
    self.init(prompt: prompt, text: text, staysOpen: staysOpen, submit: submit, tools: tools) { EmptyView() }
  }
}

private struct Unfold: Transition {
  let fills: Bool

  func body(content: Content, phase: TransitionPhase) -> some View {
    UnfoldLayout(fills: fills, share: phase.isIdentity ? 1 : 0) { content }
      .clipShape(.capsule)
      .opacity(phase.isIdentity ? 1 : 0)
  }
}

private struct UnfoldLayout: PlainLayout {
  let fills: Bool
  var share: CGFloat

  var animatableData: CGFloat {
    get { share }
    set { share = newValue }
  }

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let size = subviews.first?.sizeThatFits(fills ? proposal : .unspecified) ?? .zero

    return CGSize(width: size.width * share, height: size.height)
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    let whole = share > 0 ? bounds.width / share : bounds.width

    subviews.first?.place(
      at: bounds.origin, proposal: fills ? ProposedViewSize(width: whole, height: bounds.height) : .unspecified)
  }
}

// oxlint-disable-next-line visor/comments -- NavigationStack keeps covered pages alive, so this one's Command-R holds only while it shows
struct RefreshButton: View {
  let refresh: () async -> Void
  @State private var running = false
  @State private var shown = false

  var body: some View {
    Button {
      Task {
        running = true
        await refresh()
        running = false
      }
    } label: {
      Label("Refresh", systemImage: "arrow.triangle.2.circlepath").symbolEffect(.rotate, isActive: running)
    }
    .disabled(running)
    .keyboardShortcut(shown ? KeyboardShortcut("r", modifiers: .command) : nil)
    .hint("Refresh")
    .onAppear { shown = true }
    .onDisappear { shown = false }
  }
}
