import SwiftUI
import VisorKit

struct ContextPopover: View {
  @Environment(ConversationModel.self) private var model
  let agent: AgentStatus
  @State private var burden = Resource<ContextBurden>()
  @State private var focus = ""
  @Environment(\.dismiss) private var dismiss

  var body: some View {
    let context = agent.context
    let percent = context?.percent

    PopoverPanel(width: PopoverWidth.rich) {
      PopoverHeading("Context", note: size(context))
      PopoverMeter(
        label: context?.estimated == true ? "Used, estimated" : "Used",
        value: percent.map { "\(Int($0.rounded()))%" } ?? "Unknown", fraction: (percent ?? 0) / 100,
        tint: RingChip.context(percent))

      if let burden = burden.value, burden.tokens > 0 {
        shares(burden).padding(.horizontal, Space.sm).padding(.bottom, Space.xs)

        ForEach(burden.parts) { part in
          PopoverRow(part.label) {
          } lead: {
            RoundedRectangle(cornerRadius: 3).fill(ContextSheet.tone(part.label)).frame(width: 10, height: 10)
          } trailing: {
            Text("\(UsageLabels.tokens(part.tokens)) · \(Int((part.tokens / burden.tokens * 100).rounded()))%")
              .font(.mono(12.5))
              .foregroundStyle(Palette.muted)
          }
          .allowsHitTesting(false)
        }
      } else if let problem = burden.problem {
        PopoverNote("Couldn't measure what's in it: \(problem)")
      } else if burden.loading {
        ForEach(0..<3, id: \.self) { index in
          PopoverRow(String(GhostSamples.line(index).prefix(14))) {
          } lead: {
            RoundedRectangle(cornerRadius: 3).fill(Palette.border).frame(width: 10, height: 10)
          } trailing: {
            Text("12k · 30%").font(.mono(12.5))
          }
          .ghostRow(index, label: "Measuring what's in it")
        }
      }

      PopoverNote(
        context?.reason ?? "The provider's count from the latest reply, plus an estimate of what came after it.")

      PopoverSeparator()

      TextField("What to keep in mind (optional)", text: $focus, axis: .vertical)
        .lineLimit(1...4)
        .boardField(multiline: true)
        .padding(.horizontal, Space.sm)
        .padding(.vertical, Space.xxs)

      PopoverRow("Compact now") {
        model.compact(focus)
        dismiss()
      } lead: {
        Image(systemName: "arrow.down.right.and.arrow.up.left").foregroundStyle(Palette.accent)
      }

      PopoverNote("Summarizes the conversation so far, so it has room to keep going.")
    }
    .task { await burden.load(model.client) { [key = model.key] in try await $0.contextBurden(key) } }
  }

  private func size(_ context: AgentStatus.Context?) -> String? {
    guard let tokens = context?.tokens, let window = context?.window else { return nil }

    return "\(UsageLabels.tokens(tokens)) of \(UsageLabels.tokens(window))"
  }

  private func shares(_ burden: ContextBurden) -> some View {
    GeometryReader { bar in
      HStack(spacing: 3) {
        ForEach(burden.parts) { part in
          Capsule()
            .fill(ContextSheet.tone(part.label))
            .frame(width: max(3, bar.size.width * part.tokens / burden.tokens - 3))
        }
      }
    }
    .frame(height: 6)
    .accessibilityHidden(true)
  }
}

extension View {
  func modelPopover(
    isPresented: Binding<Bool>, current: ModelOption?, thinking: ThinkingLevel, fast: Bool? = nil,
    pick: @escaping (ModelOption) -> Void, pickThinking: @escaping (ThinkingLevel) -> Void,
    pickFast: @escaping (Bool) -> Void = { _ in }
  ) -> some View {
    chipPopover(isPresented: isPresented) {
      ModelPopover(
        current: current,
        pick: {
          pick($0)
          isPresented.wrappedValue = false
        }
      )
    }
  }

  func contextPopover(isPresented: Binding<Bool>, agent: AgentStatus) -> some View {
    chipPopover(isPresented: isPresented) { ContextPopover(agent: agent) }
  }
}
