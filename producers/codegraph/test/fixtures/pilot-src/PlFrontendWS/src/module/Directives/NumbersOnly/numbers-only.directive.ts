import { Directive, ElementRef, HostListener, Input } from "@angular/core";

const CONTROL_KEYS = ["Backspace", "Tab", "Enter", "Delete", "ArrowLeft", "ArrowRight", "Home", "End"];

@Directive({ selector: "[appNumbersOnly]" })
export class NumbersOnlyDirective {
  @Input() maxLength = 0;

  constructor(private el: ElementRef) {}

  @HostListener("keydown", ["$event"])
  onKeyDown(event: KeyboardEvent): void {
    if (CONTROL_KEYS.includes(event.key) || event.ctrlKey || event.metaKey) {
      return;
    }
    if (!/^[0-9]$/.test(event.key) || this.isFull()) {
      event.preventDefault();
    }
  }

  @HostListener("paste", ["$event"])
  onPaste(event: ClipboardEvent): void {
    const text = event.clipboardData?.getData("text") ?? "";
    if (!/^[0-9]+$/.test(text)) {
      event.preventDefault();
    }
  }

  limit(): number {
    return this.maxLength > 0 ? this.maxLength : this.el.nativeElement.maxLength;
  }

  private isFull(): boolean {
    return this.maxLength > 0 && this.el.nativeElement.value.length >= this.maxLength;
  }
}
