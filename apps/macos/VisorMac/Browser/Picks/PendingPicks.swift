import SwiftUI
import VisorKit

@MainActor
@Observable
final class PendingPicks {
  struct Item: Identifiable {
    let id = UUID()
    let pick: BrowserPick
    var image: ImageAttachment
    var marked = false
  }

  struct Outgoing {
    let text: String
    let images: [ImageAttachment]
    fileprivate let ids: Set<UUID>
  }

  static let shared = PendingPicks()

  private var drafts: [String: [Item]] = [:]
  @ObservationIgnored private var receipts: [String: (digest: String, until: ContinuousClock.Instant)] = [:]

  func items(_ conversation: String) -> [Item] { drafts[conversation] ?? [] }

  func mark(_ id: UUID, in conversation: String, as image: ImageAttachment) {
    guard let index = drafts[conversation]?.firstIndex(where: { $0.id == id }) else { return }

    drafts[conversation]?[index].image = image
    drafts[conversation]?[index].marked = true
  }

  func remove(_ id: UUID, from conversation: String) {
    drafts[conversation]?.removeAll { $0.id == id }

    if drafts[conversation]?.isEmpty == true { drafts[conversation] = nil }
  }

  func outgoing(_ conversation: String) -> Outgoing? {
    let items = items(conversation)

    guard !items.isEmpty else { return nil }

    return Outgoing(
      text: items.map(\.pick.message).joined(separator: "\n\n"), images: items.map(\.image), ids: Set(items.map(\.id)))
  }

  func sent(_ outgoing: Outgoing, in conversation: String) {
    drafts[conversation]?.removeAll { outgoing.ids.contains($0.id) }

    if drafts[conversation]?.isEmpty == true { drafts[conversation] = nil }
  }

  fileprivate func accept(_ capture: ExtensionCapture) -> CaptureRefusal.Reason? {
    let now = ContinuousClock.now

    receipts = receipts.filter { $0.value.until > now }

    if let known = receipts[capture.id] { return known.digest == capture.digest ? nil : .invalid }

    guard receipts.count < ExtensionReceiverPolicy.receipts else { return .busy }

    if let refusal = add(capture.pick, to: capture.key) { return refusal }

    receipts[capture.id] = (capture.digest, now + ExtensionReceiverPolicy.receipt)

    return nil
  }

  func add(_ pick: BrowserPick, to conversation: String) -> CaptureRefusal.Reason? {
    guard items(conversation).count < BrowserPick.most else { return .full }
    guard let image = pick.screenshot(outline: NSColor(Palette.teal).cgColor) else { return .invalid }

    drafts[conversation, default: []].append(Item(pick: pick, image: image))

    return nil
  }
}

extension View {
  func receivesExtensionPicks() -> some View {
    modifier(ExtensionReceiver())
  }
}

private struct ExtensionReceiver: ViewModifier {
  @Environment(AppModel.self) private var app
  @Environment(PaneStore.self) private var paneStore
  @State private var receiver = UUID()

  private var open: String? { paneStore.shownConversation }

  func body(content: Content) -> some View {
    let origin = app.client?.server.origin.absoluteString ?? ""
    let paired = app.queries[BrowserExtensionService.pairings].value?.contains { $0.revokedAt == nil } == true

    content
      .task(id: "\(origin) \(open ?? "") \(paired)") {
        guard paired, let client = app.client else { return }

        await receive(client)
      }
      .task(id: origin) {
        guard let client = app.client else { return }

        defer { Task { [receiver] in try? await client.unregisterReceiver(receiver) } }

        await app.queries[BrowserExtensionService.pairings].watch()
      }
  }

  private func receive(_ client: VisorClient) async {
    var registered = false

    while !Task.isCancelled {
      do {
        if !registered { try await client.registerReceiver(receiver, open: open) }

        registered = true

        for capture in try await client.receiveCaptures(receiver: receiver) {
          switch capture {
          case .success(let capture):
            let refusal = PendingPicks.shared.accept(capture)

            try? await client.acknowledgeCapture(receiver: receiver, capture: capture.id, error: refusal)
          case .failure(let refusal):
            if let id = refusal.id {
              try? await client.acknowledgeCapture(receiver: receiver, capture: id, error: .invalid)
            }
          }
        }
      } catch {
        registered = false
      }

      do { try await Task.sleep(for: ExtensionReceiverPolicy.poll) } catch { return }
    }
  }
}
