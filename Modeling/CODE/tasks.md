# HW Studio Implementation Tasks

> Layer: CODE (Implementation Tasks)
> Base: AionUi v1.7.9, hw-studio branch
> Traceability: CIM -> PIM -> PSM -> CODE

## Phase 1: Infrastructure & Routing

- [x] T007 [P] Modify `src/process/bridge/index.ts` - Add 8 HW bridge init calls to initAllBridges() and exports
- [x] T023 [P] Modify `src/renderer/router.tsx` - Add 5 HW Studio lazy-loaded routes with Suspense
- [x] T024 [P] Modify `src/renderer/components/Titlebar/index.tsx` - Change branding from AionUi to HW Studio
- [x] T025 [P] Create `src/renderer/components/HwNavigationMenu.tsx` - Hardware tools sidebar navigation menu
- [x] T026 Modify `src/renderer/sider.tsx` - Integrate HwNavigationMenu below conversation list

## Phase 1 Supporting Files

- [x] T023a [P] Create `src/renderer/pages/device/index.tsx` - DevicePanel placeholder page (RC-02)
- [x] T023b [P] Create `src/renderer/pages/dashboard/index.tsx` - Dashboard placeholder page (RC-03)
- [x] T023c [P] Create `src/renderer/pages/smarthome/index.tsx` - SmartHome placeholder page (RC-04)
- [x] T023d [P] Create `src/renderer/pages/notify/index.tsx` - NotifySettings placeholder page (RC-05)
- [x] T023e [P] Create `src/renderer/pages/editor/index.tsx` - ScriptEditor placeholder page (RC-06)

## Phase 1.5: React Context Layer

- [x] T027 Create `src/renderer/context/DeviceContext.tsx` - DeviceContext provider + useDeviceContext hook (RC-02)
- [x] T028 Create `src/renderer/context/SensorDataContext.tsx` - SensorDataContext provider + useSensorDataContext hook (RC-03)

## Phase 2: Core Services (Pending)

- [ ] T008 Create `src/services/serial-bridge.ts` (MS-01)
- [ ] T009 Create `src/services/device-detector.ts` (MS-02)
- [ ] T010 Create `src/services/driver-installer.ts` (MS-03)
- [ ] T011 Create `src/services/firmware-flasher.ts` (MS-04)
- [ ] T012 Create `src/services/mcp-embedded.ts` (MS-05)
- [ ] T013 Create `src/services/lan-discovery.ts` (MS-07)
- [ ] T014 Create `src/services/notify-center.ts` (MS-08)
- [ ] T015 Create `src/services/smarthome-bridge.ts` (MS-09)

## Phase 3: IPC Bridges (Pending)

- [x] T016 Create `src/process/bridge/hwDeviceBridge.ts` (MS-10)
- [x] T017 Create `src/process/bridge/hwFirmwareBridge.ts`
- [x] T018 Create `src/process/bridge/hwSensorBridge.ts` (MS-11)
- [ ] T019 Create `src/process/bridge/hwNotifyBridge.ts`
- [ ] T020 Create `src/process/bridge/hwSmartHomeBridge.ts`
- [x] T021 Create `src/process/bridge/hwSolutionBridge.ts`
- [x] T022 Create `src/process/bridge/hwAlertBridge.ts`
- [x] T033 Create `src/process/bridge/hwDriverBridge.ts`

## Phase 4: UI Implementation (Pending)

- [x] T034 Implement DevicePanel full page (RC-02)
- [x] T035 Implement Dashboard full page (RC-03)
- [ ] T036 Implement SmartHome full page (RC-04)
- [x] T037 Implement NotifySettings full page (RC-05)
- [ ] T038 Implement ScriptEditor full page (RC-06)

## Phase 4.2: Dialog Components

- [x] T043 Create `src/renderer/components/DeviceInitDialog.tsx` - Device initialization wizard dialog (RC-07)
- [x] T044 Create `src/renderer/components/WifiSetupDialog.tsx` - WiFi setup dialog (RC-08)
- [x] T045 Create `src/renderer/components/FirmwareFlashDialog.tsx` - Firmware flash progress dialog (RC-09)

## Phase 4.1: Chat Page Extensions (RC-01)

- [x] T046 Create `src/renderer/components/DeviceStatusBar.tsx` - Device connection status bar for chat page top (RC-01)
- [x] T047 Create `src/renderer/pages/conversation/acp/DeviceEventMessage.tsx` - Device event system message component
- [x] T048 Create `src/renderer/pages/conversation/acp/SolutionPreview.tsx` - AI solution preview card component
- [x] T049 Create `src/renderer/pages/conversation/components/PushButton.tsx` - One-click solution push button (RC-01)
- [x] T050 Create `src/renderer/pages/conversation/HardwarePrompts.tsx` - Hardware scenario quick prompt cards (RC-01)

## Dependencies

- T023 depends on T023a~T023e (placeholder pages must exist for lazy imports)
- T026 depends on T025 (HwNavigationMenu must exist before integration)
- T027/T028 (Context Layer) depend on IPC channel definitions in ipcBridge.ts
- Phase 3 IPC Bridges depend on Phase 2 Core Services
- Phase 4 UI depends on Phase 3 IPC Bridges + Phase 1.5 Context Layer
