import Testing

@testable import VisorKit

@Test func aTicketOffersAVmUnlessDevvmIsKnownToBeMissing() {
  #expect(StartRuntime.offered(nil) == [.project, .on(.host), .on(.vm)])
  #expect(StartRuntime.offered(VmTools(cli: [], vm: true)) == [.project, .on(.host), .on(.vm)])
  #expect(StartRuntime.offered(VmTools(cli: [], vm: false)) == [.project, .on(.host)])
}
