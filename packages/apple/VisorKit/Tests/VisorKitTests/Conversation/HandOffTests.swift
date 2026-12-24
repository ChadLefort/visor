import Foundation
import Testing

@testable import VisorKit

@Test func aMessageNamesTheChatsItCouldNotStart() throws {
  let decoder = JSONDecoder()
  let message = try decoder.decode(
    Message.self,
    from: Data(#"{"id":"m","role":"user","text":"@studio hi","sendOutcome":{"ids":["a","b","gone"]}}"#.utf8))
  let handOffs = try decoder.decode(
    [HandOff].self,
    from: Data(
      #"""
      [{"id":"a","instance":{"url":"https://studio.local","name":"Studio"},"status":"started"},
       {"id":"b","instance":{"url":"https://attic.local","name":"Attic"},"status":"failed","continued":true,
        "chat":{"url":"https://attic.local","key":"chat-1","summary":"Fix lint"},"error":"It's asleep",
        "model":{"provider":"anthropic","modelId":"claude-opus-5-6"}},
       {"id":"c","instance":{"url":"https://lab.local","name":"Lab"},"status":"failed","error":"Another message's"}]
      """#.utf8))
  let failed = message.failedHandOffs(among: handOffs)

  #expect(failed.map(\.trouble) == [#"Couldn't carry on "Fix lint" on Attic: It's asleep"#])
  #expect(failed.first?.askedForModel == true)
  #expect(handOffs.last?.trouble == "Couldn't start on Lab: Another message's")
}
