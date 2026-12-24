import SwiftUI
import VisorKit

struct ToolBatchView: View {
  @Environment(TranscriptRowState.self) private var rows
  @Environment(ConversationModel.self) private var model: ConversationModel?
  @Environment(\.accessibilityReduceMotion) private var still
  @Environment(\.rowChange) private var change
  let calls: [ToolCall]
  var onAsk: ((String) -> Void)?

  // oxlint-disable-next-line visor/comments
  // The header sits this far inside the panel in both states, and the panel reaches as far into the gutter, so the
  // summary stays in the reply column and nothing in the header moves as the batch opens.
  static let inset: CGFloat = 14

  private var key: String { Self.key(calls) }

  static func key(_ calls: [ToolCall]) -> String { "batch:\(calls.first?.id ?? "")" }

  var body: some View {
    let expanded = rows.isOpen(key)
    let motion = Motion.unfold(still: still)

    VStack(alignment: .leading, spacing: 0) {
      Button {
        if let change, !still {
          change { rows.toggle(key) }
        } else {
          withAnimation(motion) { rows.toggle(key) }
        }
      } label: {
        HStack(spacing: 10) {
          if ProseLook.toolLines, let call = single {
            ToolCallLine(call: call)
          } else {
            if calls.contains(where: \.running) {
              LoadingRing(size: .small)
            } else if calls.contains(where: \.failed) {
              Image(systemName: "xmark").foregroundStyle(Palette.red)
            } else {
              Image(systemName: "checkmark").foregroundStyle(Palette.green)
            }

            Text(calls.contains(where: \.running) ? Timeline.workingSummary(calls) : Timeline.summary(calls))
              .font(ProseLook.tool)
              .lineLimit(1)
              .layoutPriority(1)
              .animation(motion) { $0.foregroundStyle(expanded ? Palette.text : Palette.muted) }

            if ProseLook.toolLines, let detail {
              Text(detail).font(.mono(12.5)).foregroundStyle(Palette.dim).lineLimit(1).truncationMode(.middle)
            }
          }

          Spacer(minLength: 0)

          Image(systemName: "chevron.right")
            .font(ChatFont.caption.weight(.semibold))
            .foregroundStyle(Palette.dim)
            .animation(motion) { $0.rotationEffect(.degrees(expanded ? 90 : 0)) }
        }
        .toolBatchHeader()
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityValue(expanded ? "Expanded" : "Collapsed")

      if expanded { unfolded }
    }
    .modifier(BatchClip(cellClips: change != nil))
    .background {
      RoundedRectangle(cornerRadius: ProseLook.toolRadius)
        .fill(Palette.panel)
        .stroke(ProseLook.toolEdge)
        .animation(motion) { $0.opacity(expanded ? 1 : 0) }
    }
    .underAssistant()
    .padding(.leading, -Self.inset)
  }

  private var single: ToolCall? { calls.count == 1 ? calls.first : nil }

  @ViewBuilder private var unfolded: some View {
    #if os(macOS)
      if ProseLook.toolLines, let call = single {
        ToolInline(call: call) { rows.show(call, in: model, onAsk: onAsk) }.transition(unfolding(0))
      } else {
        rowsUnfolded
      }
    #else
      rowsUnfolded
    #endif
  }

  private var rowsUnfolded: some View {
    ForEach(Array(calls.enumerated()), id: \.element.id) { index, call in
      VStack(alignment: .leading, spacing: 0) {
        Divider().overlay(Palette.borderSubtle)

        #if os(macOS)
          if ProseLook.toolLines {
            CallFold(call: call, onAsk: onAsk)
          } else {
            ToolCallRow(call: call).onTapGesture { rows.show(call, in: model, onAsk: onAsk) }
          }
        #else
          ToolCallRow(call: call).onTapGesture { rows.show(call, in: model, onAsk: onAsk) }
        #endif
      }
      .transition(unfolding(index))
    }
  }

  private var detail: String? {
    let shown = calls.map(ToolPresentationCache.of)
    var subjects: [String] = []

    for subject in shown.map({ $0.command ?? $0.subject }) where !subject.isEmpty && !subjects.contains(subject) {
      subjects.append(subject)
    }

    let added = shown.map(\.added).reduce(0, +)
    let removed = shown.map(\.removed).reduce(0, +)
    let parts = [subjects.joined(separator: ", "), added + removed > 0 ? "+\(added) −\(removed)" : ""]
      .filter { !$0.isEmpty }

    return parts.isEmpty ? nil : parts.joined(separator: "  ")
  }

  private func unfolding(_ index: Int) -> AnyTransition {
    guard !still else { return .opacity }

    return .asymmetric(
      insertion: .opacity.combined(with: .offset(y: -6))
        .animation(Motion.unfold.delay(Motion.delay(index, of: calls.count))),
      removal: .opacity.combined(with: .offset(y: -4)).animation(Motion.crossfade))
  }
}

extension View {
  func toolBatchHeader() -> some View {
    padding(.horizontal, ToolBatchView.inset)
      .padding(.vertical, ProseLook.toolPad.batch)
      #if os(macOS)
        // oxlint-disable-next-line visor/comments -- SwiftUI min-height frames answer a zero proposal with zero
        // A min-height frame answers a zero-height proposal with zero, so the phone's batch would measure flat.
        .frame(minHeight: ProseLook.toolHeight)
      #endif
  }
}

#if os(macOS)
  private struct CallFold: View {
    @Environment(TranscriptRowState.self) private var rows
    @Environment(ConversationModel.self) private var model: ConversationModel?
    @Environment(\.accessibilityReduceMotion) private var still
    @Environment(\.rowChange) private var change
    let call: ToolCall
    var onAsk: ((String) -> Void)?

    var body: some View {
      let open = rows.isOpen(key)

      VStack(alignment: .leading, spacing: 0) {
        Button(action: toggle) {
          HStack(spacing: 10) {
            ToolCallLine(call: call)

            Image(systemName: "chevron.right")
              .font(ChatFont.caption.weight(.semibold))
              .foregroundStyle(Palette.dim)
              .rotationEffect(.degrees(open ? 90 : 0))
          }
          .padding(.horizontal, 14)
          .padding(.vertical, ProseLook.toolPad.call)
          .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityValue(open ? "Expanded" : "Collapsed")

        if open { ToolInline(call: call) { rows.show(call, in: model, onAsk: onAsk) } }
      }
    }

    private var key: String { "call:\(call.id)" }

    private func toggle() {
      if let change, !still {
        change { rows.toggle(key) }
      } else {
        withAnimation(Motion.unfold(still: still)) { rows.toggle(key) }
      }
    }
  }
#endif

// oxlint-disable-next-line visor/comments
// Rows fading out draw below the shrunk batch. A transcript cell clips them as it eases shut; elsewhere the batch does.
private struct BatchClip: ViewModifier {
  let cellClips: Bool

  func body(content: Content) -> some View {
    if cellClips {
      content
    } else {
      content.clipShape(.rect(cornerRadius: ProseLook.toolRadius))
    }
  }
}
