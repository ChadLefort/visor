import SwiftUI
import WidgetKit

@main
struct VisorWidgetsBundle: WidgetBundle {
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
