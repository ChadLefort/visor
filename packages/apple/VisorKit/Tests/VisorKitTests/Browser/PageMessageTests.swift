import Testing

@testable import VisorKit

struct PageMessageTests {
  @Test func theFirstAnswerAndEveryNewDocumentNameTheMainFrame() {
    #expect(
      PageMessage(#"{"id":3,"result":{"frameTree":{"frame":{"id":"A","url":"about:blank"},"childFrames":[]}}}"#)
        == .arrived(frame: "A"))
    #expect(
      PageMessage(
        #"{"method":"Page.frameNavigated","params":{"frame":{"id":"B"},"type":"BackForwardCacheRestore"},"sessionId":"1"}"#
      )
        == .arrived(frame: "B"))
  }

  @Test func aFrameInsideThePageLeavesItsContextAlone() {
    #expect(PageMessage(#"{"method":"Page.frameNavigated","params":{"frame":{"id":"C","parentId":"B"}}}"#) == nil)
  }

  @Test func aNewWorldIsReadyForItsBinding() {
    #expect(PageMessage(#"{"id":4,"result":{"executionContextId":15}}"#) == .prepared(context: 15))
  }

  @Test func onlyTheAppsOwnBindingReports() {
    func called(_ name: String) -> String {
      #"{"method":"Runtime.bindingCalled","params":{"name":"\#(name)","executionContextId":15,"#
        + #""payload":"{\"typing\":true,\"settled\":false,\"unusedEscape\":false}"}}"#
    }

    #expect(PageMessage(called(PageScript.binding)) == .report(PageReport(typing: true)))
    #expect(PageMessage(called("another")) == nil)
  }

  @Test func whatACommandReturnsIsNoNews() {
    #expect(PageMessage(#"{"id":5,"result":{"result":{"type":"undefined"}}}"#) == nil)
    #expect(PageMessage(#"{"id":6,"error":{"code":-32000,"message":"Cannot find context"}}"#) == nil)
  }
}
