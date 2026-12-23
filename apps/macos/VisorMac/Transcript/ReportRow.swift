import SwiftUI
import VisorKit

struct ReportRow<Mark: View, Content: View>: View {
  let title: String
  let badge: String
  @ViewBuilder let mark: Mark
  @ViewBuilder let content: Content

  var body: some View {
    AssistantRow(assistantName: badge) {
      mark.frame(height: AssistantMark.size)
    } content: {
      VStack(alignment: .leading, spacing: Space.xs) {
        HStack(spacing: Space.xs) {
          Text(title).font(ProseLook.assistantName).foregroundStyle(ProseLook.assistantNameColor).lineLimit(2)
          Text(badge)
            .font(.system(size: 12))
            .foregroundStyle(Palette.muted)
            .padding(.horizontal, Space.xs)
            .padding(.vertical, 2)
            .background(Palette.text.opacity(0.07), in: .capsule)
            .fixedSize()
        }

        content
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }
}

struct ReportMark: View {
  let symbol: String

  var body: some View {
    Image(systemName: symbol).font(.system(size: 15, weight: .medium)).foregroundStyle(Palette.muted)
  }
}

struct ReportMessage: View {
  let message: Message

  var body: some View {
    if let run = message.run {
      RunReport(message: message, run: run)
    } else {
      ReportRow(title: message.agent ?? "Agent", badge: "Background report") {
        ReportMark(symbol: "person.2")
      } content: {
        MarkdownText(text: message.text, images: .local)
        if let images = message.images, !images.isEmpty { Pictures(pictures: images.map(Picture.attached)) }
      }
    }
  }
}

private struct RunReport: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  let message: Message
  let run: Ticket.RunRow
  @State private var carrying: Run?

  private var current: Run? { model.split?.runs.first { $0.key == run.key } }

  var body: some View {
    let page = app.page(ofRun: run.key, on: run.instance)

    ReportRow(title: run.instance.map { "\(run.title) on \($0.name)" } ?? run.title, badge: "Run") {
      StatusIcon(status: run.state.status, question: run.state == .waiting, unseen: run.state == .handedBack)
    } content: {
      MarkdownText(text: message.text, images: .local)

      HStack(spacing: Space.md) {
        if let page { Button("Open this run") { app.path.append(page) } }

        if let current, current.carryOn != nil { Button("Carry on") { carrying = current } }
      }
      .buttonStyle(.plain)
      .font(ChatFont.chip)
      .foregroundStyle(Palette.accent)
      .frame(minHeight: 24)
    }
    .sheet(item: $carrying) { CarryOnSheet(run: $0) }
  }
}

extension AppModel {
  func page(ofRun key: String, on instance: RunPeer?) -> Route? {
    guard let instance else { return .conversation(key) }

    guard !instance.machine.isEmpty else { return instance.key.map(Route.conversation) }

    guard let place = group.link?.members.first(where: { $0.url == instance.machine }) else { return nil }

    return instance.key.map { .linked($0, place) }
  }
}
