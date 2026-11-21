import SwiftUI
import WidgetKit

@main
struct VisorWidgetsBundle: WidgetBundle {
  init() {
    Fonts.register()
  }

  var body: some Widget {
    NeedsYouWidget()
    WorkingWidget()
    VisorLiveActivity()
    VoiceLiveActivity()
    AskVisorControl()
    TalkToVisorControl()
    NeedsYouControl()
  }
}
