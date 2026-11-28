import SwiftUI
import VisorKit

extension View {
  /// Asks the owner about a Visor's certificate before the phone trusts it. Shown by whatever is on
  /// screen: sign-in, or the signed-in app when sign-in isn't up.
  func trustOfferAlert(shown: Bool = true) -> some View {
    modifier(TrustOfferAlert(shown: shown))
  }

  /// Sign-in over the signed-in app, for the Visor a pairing link named, with this one kept until it works.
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
      Button(offer.replaces ? "Trust It" : "Continue", role: offer.replaces ? .destructive : nil) { app.accept(offer) }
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
      .fullScreenCover(
        isPresented: Binding(
          get: { app.changingServer && !app.signedOut }, set: { if !$0 { app.stopChangingServer() } })
      ) {
        NavigationStack {
          SignInView()
            .toolbar {
              ToolbarItem(placement: .topBarLeading) {
                Button("Cancel", systemImage: "xmark") { app.stopChangingServer() }
              }
            }
        }
      }
  }
}
