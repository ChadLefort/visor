import SwiftUI
import VisorKit

struct ContextPopover: View {
  @Environment(ConversationModel.self) private var model
  let agent: AgentStatus
  @State private var burden = Resource<ContextBurden>()
  @State private var focus = ""
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var opened: String?
  @Environment(\.dismiss) private var dismiss

  var body: some View {
    let context = agent.context
    let percent = context?.percent

    PopoverPanel(width: PopoverWidth.rich) {
      PopoverHeading("Context", note: context?.size)
      PopoverMeter(
        label: context?.estimated == true ? "Used, estimated" : "Used",
        value: percent.map { "\(Int($0.rounded()))%" } ?? "Unknown", fraction: (percent ?? 0) / 100,
        tint: RingChip.context(percent))

      if let burden = burden.value, burden.tokens > 0 {
        shares(burden).padding(.horizontal, Space.sm).padding(.bottom, Space.xs)

        ForEach(burden.parts) { part in ContextPart(part: part, total: burden.tokens, opened: $opened) }
      } else if let problem = burden.problem {
        PopoverNote("Couldn't measure what's in it: \(problem)")
      } else if burden.loading {
        ForEach(0..<3, id: \.self) { index in
          PopoverRow(String(GhostSamples.line(index).prefix(14))) {
          } lead: {
            RoundedRectangle(cornerRadius: 3).fill(Palette.border).frame(width: 10, height: 10)
          } trailing: {
            Text("12k · 30%").font(.mono(.caption))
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

private struct ContextPart: View {
  let part: ContextBurden.Part
  let total: Double
  @Binding var opened: String?
  @State private var all = false

  private static let shown = 8
  private static let line: CGFloat = 22

  private var open: Bool { opened == part.label }

  var body: some View {
    PopoverRow(part.label) {
      opened = open ? nil : part.label
    } lead: {
      RoundedRectangle(cornerRadius: 3).fill(ContextSheet.tone(part.label)).frame(width: 10, height: 10)
    } trailing: {
      Text("\(UsageLabels.tokens(part.tokens)) · \(Int((part.tokens / total * 100).rounded()))%")
        .font(.mono(.caption))
        .foregroundStyle(Palette.muted)
      Image(systemName: "chevron.right")
        .font(.system(size: 11, weight: .medium))
        .foregroundStyle(Palette.dim)
        .rotationEffect(.degrees(open ? 90 : 0))
    }
    .accessibilityValue(open ? "Expanded" : "Collapsed")

    if open {
      let items = all ? part.items : Array(part.items.prefix(Self.shown))

      VStack(alignment: .leading, spacing: 0) {
        ScrollView {
          VStack(spacing: 0) {
            ForEach(Array(items.enumerated()), id: \.offset) { _, item in
              HStack(spacing: Space.sm) {
                Text(item.label).lineLimit(1).truncationMode(.middle)
                Spacer(minLength: 0)
                Text(UsageLabels.tokens(item.tokens)).font(.mono(.caption))
              }
              .font(.desk(.body))
              .foregroundStyle(Palette.muted)
              .frame(height: Self.line)
            }
          }
        }
        .frame(height: Self.line * CGFloat(min(items.count, Self.shown)))
        .scrollEdgeFades()

        if part.items.count > Self.shown {
          Button(all ? "Show fewer" : "\(part.items.count - Self.shown) more") { all.toggle() }
            .buttonStyle(.plain)
            .font(.desk(.body))
            .foregroundStyle(Palette.accent)
            .frame(height: Self.line)
        }
      }
      .padding(.leading, Space.md + 20 + Space.sm)
      .padding(.trailing, Space.md)
      .padding(.bottom, Space.xs)
    }
  }
}

extension AgentStatus.Context {
  var size: String? {
    guard let tokens, let window else { return nil }

    return "\(UsageLabels.tokens(tokens)) of \(UsageLabels.tokens(window))"
  }
}

extension View {
  func modelPopover(
    isPresented: Binding<Bool>, current: ModelOption?, thinking: ThinkingLevel, fast: Bool? = nil, inVm: Bool,
    pick: @escaping (ModelOption) -> Void, pickThinking: @escaping (ThinkingLevel) -> Void,
    pickFast: @escaping (Bool) -> Void = { _ in }
  ) -> some View {
    chipPopover(isPresented: isPresented) {
      ModelPopover(
        current: current,
        inVm: inVm,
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
