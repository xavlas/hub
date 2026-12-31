import { Directive, ElementRef, HostListener, Input } from "@angular/core";
import { DecimalPipe } from "@angular/common";
import { NgControl } from "@angular/forms";

@Directive({ selector: "[appNumberDecimal]" })
export class NumberDecimalDirective {
  @Input() decimals = 2;
  @Input() allowNegative = false;

  private previous = "";

  constructor(
    private el: ElementRef,
    private control: NgControl,
    private decimalPipe: DecimalPipe,
  ) {}

  @HostListener("input", ["$event"])
  onInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    const cleaned = this.clean(input.value);
    if (cleaned !== input.value) {
      input.value = cleaned;
      this.control.control?.setValue(cleaned);
    }
    this.previous = cleaned;
  }

  @HostListener("blur")
  onBlur(): void {
    const parsed = parseFloat(this.previous.replace(",", "."));
    if (!isNaN(parsed)) {
      const text = this.decimalPipe.transform(parsed, `1.${this.decimals}-${this.decimals}`);
      this.el.nativeElement.value = text ?? "";
    }
  }

  @HostListener("focus")
  onFocus(): void {
    this.el.nativeElement.select();
  }

  private clean(value: string): string {
    const pattern = this.allowNegative ? /[^0-9,.\-]/g : /[^0-9,.]/g;
    const stripped = value.replace(pattern, "");
    const parts = stripped.split(/[,.]/);
    if (parts.length <= 1) {
      return stripped;
    }
    return `${parts[0]},${parts.slice(1).join("").slice(0, this.decimals)}`;
  }

  summary(): string {
    return `${this.decimals}:${this.allowNegative}:${this.previous}:${this.el.nativeElement.id}`;
  }

  isNegative(): boolean {
    return this.previous.startsWith("-");
  }
}
