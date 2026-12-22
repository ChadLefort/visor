import Testing

@testable import VisorKit

@Suite("HistoryStack")
struct HistoryStackTests {
  @Test("records spots, ignores duplicates, and clears forward on a new visit")
  func recordsAndClearsForward() throws {
    var stack = HistoryStack<String>()

    stack.saw("home")
    stack.saw("home")
    stack.saw("work")
    stack.saw("code")

    #expect(stack.back == ["home", "work"])
    #expect(stack.forward.isEmpty)

    let step = try #require(stack.plan(.back, fallbackSpot: "code"))
    #expect(step == HistoryStep(from: .spot("code"), to: .spot("work"), action: .spotBack("work")))
    let destination = stack.commit(step)
    #expect(destination == "work")
    #expect(stack.back == ["home"])
    #expect(stack.forward == ["code"])

    stack.saw("github")
    #expect(stack.back == ["home", "work"])
    #expect(stack.forward.isEmpty)
  }

  @Test("steps back and forward between spots without mutating until committed")
  func stepsBackAndForward() throws {
    var stack = HistoryStack<String>()

    stack.saw("home")
    stack.saw("work")

    let preview = try #require(stack.plan(.back, fallbackSpot: "work"))
    #expect(preview.action == .spotBack("home"))
    #expect(stack.current == "work")
    #expect(stack.back == ["home"])

    let backTarget = stack.commit(preview)
    #expect(backTarget == "home")
    #expect(stack.current == "home")
    #expect(stack.back.isEmpty)
    #expect(stack.forward == ["work"])

    let forward = try #require(stack.plan(.forward, fallbackSpot: "home"))
    #expect(forward == HistoryStep(from: .spot("home"), to: .spot("work"), action: .spotForward("work")))
    let forwardTarget = stack.commit(forward)
    #expect(forwardTarget == "work")
    #expect(stack.current == "work")
    #expect(stack.back == ["home"])
    #expect(stack.forward.isEmpty)
  }

  @Test("prefers page sub-steps over spot history and tracks page depth")
  func prefersPageSubSteps() throws {
    var stack = HistoryStack<String>()

    stack.saw("home")
    stack.saw("chat")

    let firstForward = try #require(stack.plan(.forward, fallbackSpot: "chat", pageCanGoForward: true))
    #expect(firstForward == HistoryStep(from: .spot("chat"), to: .pageSub("chat", 1), action: .pageForward))
    let firstForwardSpot = stack.commit(firstForward)
    #expect(firstForwardSpot == nil)

    let secondForward = try #require(stack.plan(.forward, fallbackSpot: "chat", pageCanGoForward: true))
    #expect(secondForward == HistoryStep(from: .pageSub("chat", 1), to: .pageSub("chat", 2), action: .pageForward))
    let secondForwardSpot = stack.commit(secondForward)
    #expect(secondForwardSpot == nil)

    let firstBack = try #require(stack.plan(.back, fallbackSpot: "chat", pageCanGoBack: true))
    #expect(firstBack == HistoryStep(from: .pageSub("chat", 2), to: .pageSub("chat", 1), action: .pageBack))
    let firstBackSpot = stack.commit(firstBack)
    #expect(firstBackSpot == nil)

    let secondBack = try #require(stack.plan(.back, fallbackSpot: "chat", pageCanGoBack: true))
    #expect(secondBack == HistoryStep(from: .pageSub("chat", 1), to: .spot("chat"), action: .pageBack))
    let secondBackSpot = stack.commit(secondBack)
    #expect(secondBackSpot == nil)

    let spotBack = stack.plan(.back, fallbackSpot: "chat", pageCanGoBack: false)
    #expect(spotBack == HistoryStep(from: .spot("chat"), to: .spot("home"), action: .spotBack("home")))
  }

  @Test("page back from depth 0 still steps from pageSub(1) to spot")
  func pageBackFromZeroDepth() throws {
    var stack = HistoryStack<String>()

    stack.saw("chat")

    let step = try #require(stack.plan(.back, fallbackSpot: "chat", pageCanGoBack: true))
    #expect(step == HistoryStep(from: .pageSub("chat", 1), to: .spot("chat"), action: .pageBack))
    _ = stack.commit(step)
    #expect(stack.pageDepth == 0)
  }

  @Test("forget clears stacks, current spot, and page depth")
  func forgetResetsAllState() {
    var stack = HistoryStack<String>()

    stack.saw("home")
    stack.saw("chat")
    if let step = stack.plan(.forward, fallbackSpot: "chat", pageCanGoForward: true) {
      _ = stack.commit(step)
    }

    stack.forget()
    #expect(stack.back.isEmpty)
    #expect(stack.forward.isEmpty)
    #expect(stack.current == nil)
    #expect(stack.pageDepth == 0)
    #expect(stack.plan(.back, fallbackSpot: "home") == nil)
  }
}
