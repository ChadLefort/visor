import SwiftUI
import VisorKit

struct ToolBatchView: View {
  @Environment(TranscriptRowState.self) private var rows
  @Environment(\.accessibilityReduceMotion) private var still
  @Environment(\.rowChange) private var change
  let calls: [ToolCall]
  var onAsk: ((String) -> Void)?

  // oxlint-disable-next-line visor/comments
  // The header sits this far inside the panel in both states, and the panel reaches as far into the gutter, so the
  // summary stays in the reply column and nothing in the header moves as the batch opens.
  private static let inset: CGFloat = 14

  private var key: String { "batch:\(calls.first?.id ?? "")" }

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
          if calls.contains(where: \.running) {
            ProgressView().controlSize(.small).tint(Palette.accent)
          } else if calls.contains(where: \.failed) {
            Image(systemName: "xmark").foregroundStyle(Palette.red)
          } else {
            Image(systemName: "checkmark").foregroundStyle(Palette.green)
          }

          Text(calls.contains(where: \.running) ? Timeline.workingSummary(calls) : Timeline.summary(calls))
            .font(.subheadline.weight(.medium))
            .lineLimit(1)
            .animation(motion) { $0.foregroundStyle(expanded ? Palette.text : Palette.muted) }

          Spacer(minLength: 0)

          Image(systemName: "chevron.right")
            .font(.caption.weight(.semibold))
            .foregroundStyle(Palette.dim)
            .animation(motion) { $0.rotationEffect(.degrees(expanded ? 90 : 0)) }
        }
        .padding(.horizontal, Self.inset)
        .padding(.vertical, 12)
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityValue(expanded ? "Expanded" : "Collapsed")

      if expanded {
        ForEach(Array(calls.enumerated()), id: \.element.id) { index, call in
          VStack(alignment: .leading, spacing: 0) {
            Divider().overlay(Palette.borderSubtle)
            ToolCallRow(call: call).onTapGesture { rows.show(call, onAsk: onAsk) }
          }
          .transition(unfolding(index))
        }
      }
    }
    .modifier(BatchClip(cellClips: change != nil))
    .background {
      RoundedRectangle(cornerRadius: 14)
        .fill(Palette.panel)
        .stroke(Palette.borderSubtle)
        .animation(motion) { $0.opacity(expanded ? 1 : 0) }
    }
    .underAssistant()
    .padding(.leading, -Self.inset)
  }

  private func unfolding(_ index: Int) -> AnyTransition {
    guard !still else { return .opacity }

    return .asymmetric(
      insertion: .opacity.combined(with: .offset(y: -6))
        .animation(Motion.unfold.delay(Motion.delay(index, of: calls.count))),
      removal: .opacity.combined(with: .offset(y: -4)).animation(Motion.crossfade))
  }
}

// oxlint-disable-next-line visor/comments
// Rows fading out draw below the shrunk batch. A transcript cell clips them as it eases shut; elsewhere the batch does.
private struct BatchClip: ViewModifier {
  let cellClips: Bool

  func body(content: Content) -> some View {
    if cellClips {
      content
    } else {
      content.clipShape(.rect(cornerRadius: 14))
    }
  }
}
