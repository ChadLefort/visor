import SwiftUI
import VisorKit

extension View {
  func trustOfferAlert(shown: Bool = true) -> some View {
    modifier(TrustOfferAlert(shown: shown))
  }

  func changingServer() -> some View {
    modifier(ChangingServer())
  }
}

private struct TrustOfferAlert: ViewModifier {
  @Environment(AppModel.self) private var app
  let shown: Bool

  func body(content: Content) -> some View {
    let offer = app.trustOffer

    content.alert(
      offer?.title ?? "",
      isPresented: Binding(get: { shown && app.trustOffer != nil }, set: { if !$0 { app.trustOffer = nil } }),
      presenting: offer
    ) { offer in
      Button(offer.replaces ? "Trust it" : "Continue", role: offer.replaces ? .destructive : nil) { app.accept(offer) }
      Button("Cancel", role: .cancel) { app.trustOffer = nil }
    } message: { offer in
      Text(offer.message)
    }
  }
}

private struct ChangingServer: ViewModifier {
  @Environment(AppModel.self) private var app

  func body(content: Content) -> some View {
    content
      .trustOfferAlert(shown: !app.signedOut && !app.changingServer)
      .coversScreen(
        isPresented: Binding(
          get: { app.changingServer && !app.signedOut }, set: { if !$0 { app.stopChangingServer() } })
      ) {
        #if os(macOS)
          VStack(spacing: 0) {
            SheetHeader(title: "Sign in to another Visor").id(app.pendingTwoFactor == nil)
            SignInView(inSheet: true).frame(maxHeight: 640).fixedSize(horizontal: false, vertical: true)
          }
          .frame(width: 460)
          .background(Palette.panel)
        #else
          NavigationStack {
            SignInView()
              .barItems {
                ToolbarItem(placement: .barClose) {
                  Button("Cancel", systemImage: "xmark") { app.stopChangingServer() }
                }
              }
          }
        #endif
      }
  }
}
