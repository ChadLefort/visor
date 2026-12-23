import SwiftUI
import VisorKit

struct CouncilReview: View {
  let id: String
  let council: String
  let text: String

  var body: some View { CouncilFindings(id: id, council: council, blocks: CouncilReportBlock.read(text)) }
}

private struct CouncilFindings: View {
  @Environment(ConversationModel.self) private var model
  @Environment(TranscriptRowState.self) private var rows
  let id: String
  let council: String
  let blocks: [CouncilReportBlock]

  var body: some View {
    let findings = blocks.flatMap { block -> [CouncilFinding] in
      if case .findings(let findings) = block { findings } else { [] }
    }
    let ticked = findings.filter { !rows.isOpen(key($0)) }

    VStack(alignment: .leading, spacing: ProseLook.headingGap.above) {
      ForEach(Array(blocks.enumerated()), id: \.offset) { _, block in
        switch block {
        case .markdown(let text): MarkdownText(text: text.trimmingCharacters(in: .newlines))
        case .findings(let findings):
          VStack(alignment: .leading, spacing: Space.md) { ForEach(findings) { row($0) } }
        }
      }

      if !findings.isEmpty {
        Button("Fix \(ticked.count) \(ticked.count == 1 ? "finding" : "findings")") {
          model.drafted = CouncilFinding.fixMessage(council, ticked)
        }
        .buttonStyle(BoardButtonStyle(prominent: true))
        .disabled(ticked.isEmpty)
      }
    }
  }

  private func key(_ finding: CouncilFinding) -> String { "unticked:\(id):\(finding.index)" }

  private func row(_ finding: CouncilFinding) -> some View {
    let key = key(finding)

    return VStack(alignment: .leading, spacing: Space.xxs) {
      Toggle(isOn: Binding(get: { !rows.isOpen(key) }, set: { if $0 == rows.isOpen(key) { rows.toggle(key) } })) {
        HStack(spacing: Space.xs) {
          Text(finding.severity)
            .font(.system(size: 12, weight: .medium))
            .foregroundStyle(tint(finding.tone))
            .padding(.horizontal, Space.xs)
            .padding(.vertical, 2)
            .background(tint(finding.tone).opacity(0.12), in: .capsule)
            .fixedSize()

          if let path = finding.path { Text(path).font(.mono(13)).lineLimit(1).truncationMode(.middle).help(path) }

          if let source = finding.source {
            Text(source).font(.system(size: 13)).foregroundStyle(Palette.dim).lineLimit(1).layoutPriority(-1)
          }
        }
      }
      .toggleStyle(BoardCheckStyle())
      .accessibilityLabel([finding.severity, finding.path, finding.text].compactMap(\.self).joined(separator: ", "))

      MarkdownText(text: finding.text).padding(.leading, 20 + Space.md)
    }
  }

  private func tint(_ tone: CouncilFinding.Tone) -> Color {
    switch tone {
    case .danger: Palette.red
    case .warning: Palette.yellow
    case .muted: Palette.muted
    }
  }
}
