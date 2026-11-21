import Testing

@testable import VisorKit

@Test func escapesWhatAQueryWouldOtherwiseSplitOn() {
  #expect(
    VisorClient.path("/api/code/tree", ["folder": "/work/R&D notes", "timeZone": "Etc/GMT+5"])
      == "/api/code/tree?folder=%2Fwork%2FR%26D%20notes&timeZone=Etc%2FGMT%2B5")
  #expect(VisorClient.escape("a=b") == "a%3Db")
}
