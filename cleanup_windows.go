package main

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"github.com/go-ole/go-ole"
	"golang.org/x/sys/windows"
)

// A copied file can trigger the same Create event as a new EFT screenshot.
// Keep old, unrecognised and manually imported files out of the recycle path.
func freshShot(s screenshot) bool {
	if filepath.Base(s.name) != s.name {
		return false
	}
	p, err := parsePosition(s.name)
	if err != nil || p != s.Position {
		return false
	}
	at := time.UnixMilli(s.At)
	for _, layout := range []string{"2006-01-02[15-04]", "2006-01-02[15-04-05]", "2006-01-02_15-04-05"} {
		if len(s.name) < len(layout) {
			continue
		}
		ts, err := time.ParseInLocation(layout, s.name[:len(layout)], time.Local)
		if err == nil && !at.Before(ts) && at.Sub(ts) < 65*time.Second {
			return true
		}
	}
	return false
}

func (t *tracker) recycleShot(ctx context.Context, s screenshot) {
	if !freshShot(s) || time.Since(time.UnixMilli(s.At)).Abs() > 30*time.Second {
		return
	}
	path := filepath.Join(t.shots, s.name)
	first, err := os.Lstat(path)
	if err != nil || !first.Mode().IsRegular() {
		return
	}
	// Wait for EFT to close its writer. Never fall back to permanent deletion.
	for i := 0; i < 10; i++ {
		select {
		case <-ctx.Done():
			return
		case <-time.After(200 * time.Millisecond):
		}
		if !t.cleanup() {
			return
		}
		info, err := os.Lstat(path)
		if err != nil || !info.Mode().IsRegular() || !os.SameFile(first, info) {
			return
		}
		if info.Size() == 0 {
			continue
		}
		ptr, err := windows.UTF16PtrFromString(path)
		if err != nil {
			break
		}
		h, err := windows.CreateFile(ptr, windows.GENERIC_READ, 0, nil, windows.OPEN_EXISTING, windows.FILE_ATTRIBUTE_NORMAL, 0)
		if err != nil {
			continue
		}
		windows.CloseHandle(h)
		if recycleFile(path) {
			return
		}
		break
	}
	t.emit("invalid", "Точка сохранена. Не удалось отправить снимок в корзину.")
}

// Use the Windows Shell IFileOperation interface for one local file.
// https://learn.microsoft.com/windows/win32/api/shobjidl_core/nn-shobjidl_core-ifileoperation
func recycleFile(path string) bool {
	if !filepath.IsAbs(path) || strings.HasPrefix(path, `\\`) {
		return false
	}
	root, err := windows.UTF16PtrFromString(filepath.VolumeName(path) + `\`)
	if err != nil || windows.GetDriveType(root) != windows.DRIVE_FIXED {
		return false
	}
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	if err := ole.CoInitializeEx(0, ole.COINIT_APARTMENTTHREADED); err != nil {
		if e, ok := err.(*ole.OleError); !ok || e.Code() != 1 {
			return false
		}
	}
	defer ole.CoUninitialize()
	cls := ole.NewGUID("{3AD05575-8857-4850-9277-11B85BDB8E09}")
	iid := ole.NewGUID("{947AAB5F-0A5C-4C13-B4D6-4BF7836FC9F8}")
	op, err := ole.CreateInstance(cls, iid)
	if err != nil {
		return false
	}
	defer op.Release()
	ptr, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return false
	}
	shellItem := ole.NewGUID("{43826D1E-E718-42EE-BC55-A1E261C37BFE}")
	var item *ole.IUnknown
	create := windows.NewLazySystemDLL("shell32.dll").NewProc("SHCreateItemFromParsingName")
	hr, _, _ := create.Call(uintptr(unsafe.Pointer(ptr)), 0, uintptr(unsafe.Pointer(shellItem)), uintptr(unsafe.Pointer(&item)))
	if int32(hr) < 0 || item == nil {
		return false
	}
	defer item.Release()
	// COM method offsets in shobjidl_core.h, including IUnknown.
	const setFlags, deleteItem, perform = 5, 18, 21
	const recycle = 0x80000
	const silent, noConfirmation, noErrorUI, warnOnPermanent = 4, 0x10, 0x400, 0x4000
	v := (*[23]uintptr)(unsafe.Pointer(op.RawVTable))
	self := uintptr(unsafe.Pointer(op))
	hr, _, _ = syscall.SyscallN(v[setFlags], self, recycle|silent|noConfirmation|noErrorUI|warnOnPermanent)
	if int32(hr) < 0 {
		return false
	}
	hr, _, _ = syscall.SyscallN(v[deleteItem], self, uintptr(unsafe.Pointer(item)), 0)
	if int32(hr) < 0 {
		return false
	}
	hr, _, _ = syscall.SyscallN(v[perform], self)
	_, err = os.Lstat(path)
	return int32(hr) >= 0 && os.IsNotExist(err)
}
