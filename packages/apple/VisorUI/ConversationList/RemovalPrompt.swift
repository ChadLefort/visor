import SwiftUI
import VisorKit

@Observable
final class RemovalPrompt {
  fileprivate(set) var removal: Removal?
  private(set) var preparing = false

  func prepare(_ plan: RemovalPlan, in app: AppModel) {
    guard let client = app.client else { return }

    preparing = true

    Task {
      removal = await plan.removal(asking: app, on: client)
      preparing = false
    }
  }
}

extension View {
  func removalPrompt(_ prompt: RemovalPrompt, in app: AppModel, removed: @escaping () -> Void) -> some View {
    confirmationDialog(
      prompt.removal?.title ?? "",
      isPresented: Binding(get: { prompt.removal != nil }, set: { if !$0 { prompt.removal = nil } }),
      titleVisibility: .visible, presenting: prompt.removal
    ) { removal in
      Button("Remove", role: .destructive) {
        app.performEach(removal.requests)
        removed()
      }
    } message: { removal in
      Text(removal.outcome)
    }
  }
}
