import SwiftUI
import VisorKit

@Observable
final class ExtensionRequest {
  var offer: ExtensionOffer?
  private(set) var running = false
  var problem: String?

  func ask(for id: String) {
    problem = nil
    running = true

    Task {
      do {
        offer = try await ExtensionLibrary.shared.offer(id)
      } catch {
        problem = StoreDownload.explain(error)
      }

      running = false
    }
  }
}

extension View {
  func asksToAdd(_ request: ExtensionRequest) -> some View {
    @Bindable var request = request

    return alert("Add “\(request.offer?.name ?? "")”?", isPresented: $request.offer.shown(), presenting: request.offer)
    {
      offer in
      Button("Add extension") { ExtensionLibrary.shared.add(offer) }
      Button("Cancel", role: .cancel) {}
    } message: { offer in
      Text(offer.question)
    }
  }
}

struct AddExtensionButton: View {
  let tab: BrowserTab
  let wide: Bool
  let request: ExtensionRequest
  @Environment(\.barControlHeight) private var height

  static func offers(on tab: BrowserTab) -> String? {
    tab.address.flatMap(StoreExtension.id(at:)).flatMap { id in
      ExtensionLibrary.shared.added.contains { $0.id == id } ? nil : id
    }
  }

  var body: some View {
    if let id = Self.offers(on: tab) {
      Button {
        request.ask(for: id)
      } label: {
        HStack(spacing: Space.xs) {
          if request.running { LoadingRing(size: .mini) } else { Image(systemName: "puzzlepiece.extension") }

          if wide { Text("Add to Visor").font(.desk(.body, weight: .medium)) }
        }
        .padding(.horizontal, Space.sm)
        .frame(height: height - BarButtonStyle.inset * 2)
        .contentShape(.capsule)
      }
      .fixedSize()
      .buttonStyle(.plain)
      .foregroundStyle(Palette.accent)
      .disabled(request.running)
      .padding(BarButtonStyle.inset)
      .controlGlass(in: .capsule)
      .hint("Add to Visor")
      .accessibilityLabel("Add to Visor")
      .onChange(of: request.problem) { if let problem = $1 { tab.notice = problem } }
    }
  }
}
