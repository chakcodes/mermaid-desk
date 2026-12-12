import Foundation
import Virtualization

// No NIC, no shared home folder, no persistent disks. The root filesystem is a disposable initramfs.
final class Boot: NSObject, VZVirtualMachineDelegate {
    var vm: VZVirtualMachine!
    func guestDidStop(_ virtualMachine: VZVirtualMachine) { exit(0) }
    func virtualMachine(_ virtualMachine: VZVirtualMachine, didStopWithError error: Error) {
        FileHandle.standardError.write(Data("\(error)\n".utf8)); exit(1)
    }
    func run() throws {
        guard VZVirtualMachine.isSupported, VZLinuxRosettaDirectoryShare.availability == .installed else {
            print("Virtualization or preinstalled Linux Rosetta unavailable"); exit(2)
        }
        let config = VZVirtualMachineConfiguration()
        config.platform = VZGenericPlatformConfiguration()
        config.cpuCount = 4
        config.memorySize = 4 * 1024 * 1024 * 1024
        let boot = VZLinuxBootLoader(kernelURL: URL(fileURLWithPath: "Image"))
        boot.initialRamdiskURL = URL(fileURLWithPath: "initrd.gz")
        boot.commandLine = "console=hvc0 rdinit=/init panic=2 quiet"
        config.bootLoader = boot
        let console = VZVirtioConsoleDeviceSerialPortConfiguration()
        console.attachment = VZFileHandleSerialPortAttachment(fileHandleForReading: nil, fileHandleForWriting: .standardOutput)
        config.serialPorts = [console]
        config.entropyDevices = [VZVirtioEntropyDeviceConfiguration()]
        let rosetta = VZVirtioFileSystemDeviceConfiguration(tag: "rosetta")
        rosetta.share = try VZLinuxRosettaDirectoryShare()
        func folder(_ tag: String, readOnly: Bool) -> VZVirtioFileSystemDeviceConfiguration {
            let device = VZVirtioFileSystemDeviceConfiguration(tag: tag)
            device.share = VZSingleDirectoryShare(directory: VZSharedDirectory(url: URL(fileURLWithPath: tag, isDirectory: true), readOnly: readOnly))
            return device
        }
        config.directorySharingDevices = [rosetta,folder("input",readOnly:true),folder("result",readOnly:false)]
        try config.validate()
        vm = VZVirtualMachine(configuration: config)
        vm.delegate = self
        vm.start { outcome in
            switch outcome {
            case .failure(let error): print("Start failed",error); exit(3)
            case .success: print("Guest started (no network device).")
            }
        }
    }
}
let host = Boot()
try host.run()
DispatchQueue.main.asyncAfter(deadline: .now() + 180) { print("Guest timed out"); exit(4) }
dispatchMain()
