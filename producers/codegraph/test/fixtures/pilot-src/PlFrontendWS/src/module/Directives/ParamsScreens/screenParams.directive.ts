import { Directive, Input, OnChanges, SimpleChanges, TemplateRef, ViewContainerRef } from "@angular/core";
import { ParamsService } from "../../services/params.service";

@Directive({ selector: "[appScreenParam]" })
export class ScreenParamsDirective implements OnChanges {
  @Input() appScreenParam = "";

  constructor(
    private template: TemplateRef<unknown>,
    private container: ViewContainerRef,
    private params: ParamsService,
  ) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (changes["appScreenParam"]) {
      this.render();
    }
  }

  private render(): void {
    this.container.clear();
    if (this.params.isEnabled(this.appScreenParam)) {
      this.container.createEmbeddedView(this.template);
    }
  }
}
